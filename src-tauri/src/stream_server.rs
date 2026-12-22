//! The app's `stream` files over plain HTTP, for Linux.
//!
//! WebKitGTK plays media through GStreamer and hands it only the addresses it
//! knows (http, https, blob). A `stream://localhost/...` video is refused
//! before the app's handler is asked, so downloaded episodes and the files
//! that need a Referer never played. Here the same files are served from
//! 127.0.0.1, on a port of the system's choosing, under a path only the app's
//! own pages are told (another program or site can't guess it).
//!
//! The handlers answer at most one chunk at a time, which other WebViews ask
//! again for. GStreamer takes the end of an answer for the end of the file,
//! so here one answer carries the whole range, fetched chunk by chunk as the
//! player reads it.

use crate::ranges::{last_byte, send_next};
use std::future::Future;
use std::io::{Error, Read, Result};
use std::time::Duration;
use tauri::Wry;
use tauri::http::Response;
use tauri::plugin::{Builder, TauriPlugin};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

const LONGEST_HEAD: usize = 16 * 1024;
const HEAD_TIME: Duration = Duration::from_secs(10);

/// The page reads the address from `window.__KUROGANE_STREAM__`
/// (src/lib/stream-url.ts). Without a port the page keeps `stream://`.
pub fn init() -> TauriPlugin<Wry> {
    let plugin = Builder::new("stream-server");
    match open() {
        Err(error) => {
            eprintln!("Downloaded episodes can't be played: {error}");
            plugin.build()
        }
        Ok((listener, key, port)) => plugin
            // A download window shows another site: it isn't told.
            .js_init_script(format!(
                "if (location.protocol === 'tauri:' || location.hostname === 'localhost') window.__KUROGANE_STREAM__ = 'http://127.0.0.1:{port}/{key}/';"
            ))
            .setup(move |app, _| {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    let Ok(listener) = tokio::net::TcpListener::from_std(listener) else { return };
                    loop {
                        let Ok((socket, _)) = listener.accept().await else {
                            tokio::time::sleep(Duration::from_millis(200)).await;
                            continue;
                        };
                        let (app, key) = (app.clone(), key.clone());
                        // An error here is the player leaving, as it does on every seek.
                        tauri::async_runtime::spawn(async move {
                            let _ = answer(socket, &key, |path, range| {
                                let request = tauri::http::Request::builder()
                                    .uri(format!("stream://localhost/{path}"))
                                    .header("range", range)
                                    .body(Vec::new());
                                let app = app.clone();
                                async move { crate::stream_response(app, request.unwrap_or_default()).await }
                            })
                            .await;
                        });
                    }
                });
                Ok(())
            })
            .build(),
    }
}

fn open() -> Result<(std::net::TcpListener, String, u16)> {
    let mut random = [0u8; 16];
    std::fs::File::open("/dev/urandom")?.read_exact(&mut random)?;
    let key = random.iter().map(|byte| format!("{byte:02x}")).collect();
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))?;
    listener.set_nonblocking(true)?;
    let port = listener.local_addr()?.port();
    Ok((listener, key, port))
}

#[derive(Debug, PartialEq)]
struct Asked {
    path: String,
    /// The first byte, and the last one when it is named.
    range: Option<(u64, Option<u64>)>,
    head_only: bool,
}

/// What a request asks for, or `None` when it isn't one of this app's.
fn asked(head: &str, key: &str) -> Option<Asked> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let (method, target) = (first.next()?, first.next()?);
    let path = target.strip_prefix('/')?.strip_prefix(key)?.strip_prefix('/')?;
    let range = lines
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.eq_ignore_ascii_case("range"))
        .and_then(|(_, value)| byte_range(value));
    ["GET", "HEAD"].contains(&method).then(|| Asked { path: path.to_owned(), range, head_only: method == "HEAD" })
}

/// `bytes=N-` or `bytes=N-M`. Any other form is left out, which HTTP allows:
/// the answer is then the whole file.
fn byte_range(value: &str) -> Option<(u64, Option<u64>)> {
    let (start, end) = value.trim().strip_prefix("bytes=")?.split_once('-')?;
    let start = start.trim().parse().ok()?;
    let end = match end.trim() {
        "" => None,
        end => Some(end.parse().ok().filter(|end| *end >= start)?),
    };
    Some((start, end))
}

fn total_in(response: &Response<Vec<u8>>) -> Option<u64> {
    response.headers().get("content-range")?.to_str().ok()?.rsplit_once('/')?.1.parse().ok()
}

async fn answer<F, Part>(mut socket: TcpStream, key: &str, part: F) -> Result<()>
where
    F: Fn(String, String) -> Part,
    Part: Future<Output = Response<Vec<u8>>>,
{
    let head = tokio::time::timeout(HEAD_TIME, read_head(&mut socket)).await.map_err(Error::other)??;
    let Some(asked) = asked(&head, key) else {
        return socket.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
    };
    let (start, wanted) = asked.range.unwrap_or_default();
    let ask = |from: u64, to: Option<u64>| {
        part(asked.path.clone(), format!("bytes={from}-{}", to.map(|to| to.to_string()).unwrap_or_default()))
    };
    let first = ask(start, wanted).await;
    let kind = first.headers().get("content-type").and_then(|kind| kind.to_str().ok()).unwrap_or("application/octet-stream");
    let end = total_in(&first).filter(|_| first.status() == 206).and_then(|total| Some((last_byte(start, wanted, total)?, total)));
    let mut head = match end {
        Some((end, total)) if asked.range.is_some() => {
            format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{end}/{total}\r\nContent-Length: {}\r\n", end - start + 1)
        }
        Some((_, total)) => format!("HTTP/1.1 200 OK\r\nContent-Length: {total}\r\n"),
        // An error, or a file whose size nobody knows: as it came.
        None => {
            let range = first.headers().get("content-range").and_then(|range| range.to_str().ok());
            let range = range.map(|range| format!("Content-Range: {range}\r\n")).unwrap_or_default();
            format!("HTTP/1.1 {}\r\n{range}Content-Length: {}\r\n", first.status(), first.body().len())
        }
    };
    head += &format!("Content-Type: {kind}\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
    socket.write_all(head.as_bytes()).await?;
    if asked.head_only {
        return Ok(());
    }
    let mut body = first.into_body();
    let Some((end, _)) = end else {
        return socket.write_all(&body).await;
    };
    let mut at = start;
    loop {
        let (send, next) = send_next(at, end, body.len() as u64);
        body.truncate(send as usize);
        socket.write_all(&body).await?;
        let Some(next) = next else {
            return socket.shutdown().await;
        };
        at = next;
        let mut next = ask(at, Some(end)).await;
        if next.status() != 206 {
            // One lost connection needn't stop the video.
            next = ask(at, Some(end)).await;
        }
        if next.status() != 206 || next.body().is_empty() {
            return Err(Error::other("the file stopped"));
        }
        body = next.into_body();
    }
}

async fn read_head(socket: &mut TcpStream) -> Result<String> {
    let mut head = Vec::new();
    let mut piece = [0u8; 2048];
    while !head.windows(4).any(|end| end == b"\r\n\r\n") {
        let read = socket.read(&mut piece).await?;
        if read == 0 || head.len() > LONGEST_HEAD {
            return Err(Error::other("not a request"));
        }
        head.extend_from_slice(&piece[..read]);
    }
    String::from_utf8(head).map_err(Error::other)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_only_the_apps_own_pages() {
        let ask = |line: &str| asked(&format!("{line} HTTP/1.1\r\nHost: 127.0.0.1\r\nrange: bytes=5-\r\n\r\n"), "key");
        assert_eq!(ask("GET /key/episode%2Fa"), Some(Asked { path: "episode%2Fa".to_owned(), range: Some((5, None)), head_only: false }));
        assert!(ask("HEAD /key/a").unwrap().head_only);
        for bad in ["GET /episode%2Fa", "GET /other/a", "GET /keya", "GET /key", "GET /", "POST /key/a", "GET"] {
            assert_eq!(ask(bad), None, "{bad}");
        }
    }

    #[test]
    fn reads_ranges() {
        assert_eq!(byte_range(" bytes=0-"), Some((0, None)));
        assert_eq!(byte_range("bytes=7-9"), Some((7, Some(9))));
        for other in ["bytes=-500", "bytes=9-7", "bytes=0-1,5-6", "items=0-1", "bytes=x-"] {
            assert_eq!(byte_range(other), None, "{other}");
        }
    }

    /// A file of `size` bytes given out at most `chunk` bytes at a time.
    async fn served(size: usize, chunk: usize, request: &str) -> (String, Vec<u8>) {
        let file: Vec<u8> = (0..size).map(|at| (at % 251) as u8).collect();
        let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).await.unwrap();
        client.write_all(request.as_bytes()).await.unwrap();
        let (socket, _) = listener.accept().await.unwrap();
        let mut reply = Vec::new();
        let (sent, read) = tokio::join!(
            answer(socket, "key", |_, range| {
                let (start, end) = byte_range(&range).unwrap();
                let response = match last_byte(start, end, size as u64) {
                    None => Response::builder().status(416).body(Vec::new()),
                    Some(end) => {
                        let end = end.min(start + chunk as u64 - 1);
                        Response::builder()
                            .status(206)
                            .header("content-type", "video/mp4")
                            .header("content-range", format!("bytes {start}-{end}/{size}"))
                            .body(file[start as usize..=end as usize].to_vec())
                    }
                };
                async move { response.unwrap() }
            }),
            client.read_to_end(&mut reply)
        );
        sent.unwrap();
        read.unwrap();
        let split = reply.windows(4).position(|end| end == b"\r\n\r\n").unwrap() + 4;
        (String::from_utf8(reply[..split].to_vec()).unwrap(), reply[split..].to_vec())
    }

    #[tokio::test]
    async fn one_answer_carries_the_whole_range() {
        let whole: Vec<u8> = (0..1000).map(|at| (at % 251) as u8).collect();
        let (head, body) = served(1000, 64, "GET /key/a HTTP/1.1\r\n\r\n").await;
        assert!(head.starts_with("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\nContent-Type: video/mp4"), "{head}");
        assert_eq!(body, whole);

        let (head, body) = served(1000, 64, "GET /key/a HTTP/1.1\r\nRange: bytes=100-\r\n\r\n").await;
        assert!(head.starts_with("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 100-999/1000\r\nContent-Length: 900\r\n"), "{head}");
        assert_eq!(body, whole[100..]);

        let (head, body) = served(1000, 64, "GET /key/a HTTP/1.1\r\nRange: bytes=10-199\r\n\r\n").await;
        assert!(head.contains("Content-Length: 190\r\n"), "{head}");
        assert_eq!(body, whole[10..200]);

        let (head, body) = served(1000, 64, "HEAD /key/a HTTP/1.1\r\n\r\n").await;
        assert!(head.contains("Content-Length: 1000\r\n") && body.is_empty(), "{head}");
        assert!(served(1000, 64, "GET /key/a HTTP/1.1\r\nRange: bytes=1000-\r\n\r\n").await.0.starts_with("HTTP/1.1 416"));
        assert!(served(1000, 64, "GET /guess/a HTTP/1.1\r\n\r\n").await.0.starts_with("HTTP/1.1 404"));
    }
}
