import { ICON_BODIES, type IconName } from "./icons.ts";

/*
 * VidFast's player in the clothes of the app's own. It takes play, pause and seek
 * only from websites it has verified, but anyone may dress it: options in its
 * address and one stylesheet, on the names it gives its parts
 * (https://docs.vidfast.vc/customization).
 */

/** For its address. Its Cast button leaves the corner where the app's settings are. */
export const VIDFAST_OPTIONS: Readonly<Record<string, string>> = {
  theme: "ffffff",
  font: "system-ui",
  chromecastPosition: "top-left",
  fullscreenBehavior: "external",
  vars: JSON.stringify({ "menu-background": "rgba(30,30,32,.82)", "menu-radius": "12px" }),
};

/** An icon is one path. */
const drawn = (name: IconName): string => /\bd="([^"]+)"/.exec(ICON_BODIES[name])![1]!;

/*
 * It takes no value over 500 characters. These drawings of MingCute's are longer,
 * so they are redrawn here with fewer points, the same to the eye at this size.
 */
const TEN = "M7 11c-1.5-.1-2-1.9-.8-2.7l1.5-1c1-.6 2.2 0 2.3 1.2v7c-.2 2-2.8 2-3 0v-4.5zM14.1 17c-1.8-.3-3-1.7-3.1-3.5v-3c.3-4.8 6.8-4.5 7 0v3c-.2 2.2-1.7 3.6-3.9 3.5zM14.4 10c-.3.1-.4.3-.4.6v2.8c.1.7.9.7 1 0v-2.8c0-.4-.2-.7-.6-.6z";
const BACK = "M7.2 2.7c5.3-2.6 11.6-.8 14.2 4.7 1 1.9 1.3 4 1 6.1-.2 1.5-.8 2.9-1.6 4.2-1.4 2.2-3.6 3.8-6.1 4.4-3.4.9-7 0-9.6-2.2-.8-.7-1.4-1.5-2-2.4-.7-1.1-2.9-6.2-.6-6.9 .8-.3 1.6.1 1.9.8 .2.6.1 1.2.2 1.7 .4 2.7 2.3 5.1 4.9 6 6.3 2.2 12.2-4.5 9.2-10.4-.8-1.8-2.4-3.2-4.2-3.8-1.8-.6-3.7-.6-5.4.2-.8.3-1.5.7-2.1 1.3-.8.7-1.7 2.1-3 1.1-.4-.4-.5-.8-.5-1.3l.5-4.4c.2-1.3 2-1.8 2.8-.6 .2.4.3 1 .4 1.5z";
const FORWARD = "M16.8 2.7c.1-.5.2-1.1.4-1.5 .8-1.2 2.6-.7 2.8.6l.5 4.4c0 .5-.1.9-.5 1.3-1.3 1-2.2-.4-3-1.1-.6-.6-1.3-1-2.1-1.3-1.7-.8-3.6-.8-5.4-.2-1.8.6-3.4 2-4.2 3.8-3 5.9 2.9 12.6 9.2 10.4 2.6-.9 4.5-3.3 4.9-6 .1-.5 0-1.1.2-1.7 .3-.7 1.1-1.1 1.9-.8 2.3.7.1 5.8-.6 6.9-.6.9-1.2 1.7-2 2.4-2.6 2.2-6.2 3.1-9.6 2.2-2.5-.6-4.7-2.2-6.1-4.4-.8-1.3-1.4-2.7-1.6-4.2-1-7.3 5.6-13.4 12.8-11.7 .8.2 1.6.5 2.4.9z";
const LOUDSPEAKER = "M6.7 16h-2.7c-1.1-.1-1.9-.9-2-2v-4c.1-1.2.9-1.9 2-2h2.7l6.6-4.7c.7-.5 1.6 0 1.7.9v15.6c-.1.9-1 1.4-1.7.9l-6.6-4.7z";
const WAVES = "M19.3 6.6c.6.2 1 .8 1.4 1.3 1 1.4 1.4 3 1.3 4.7-.1.6-.2 1.2-.4 1.8-.3.8-1.5 3.2-2.7 3.1-.3-.1-.5-.2-.7-.5-.7-.9.5-1.5.9-2.2 1.2-1.7 1.1-4-.1-5.8l-.3-.4c-.2-.2-.5-.4-.6-.7-.4-.8.4-1.5 1.2-1.3zM17.3 8.8c.6.2 1.1.9 1.3 1.5 .4.7.5 1.6.3 2.4-.1.8-1.2 3.3-2.5 2.3-.2-.1-.4-.4-.4-.7 0-.7.9-1.2 1-2.2 .1-1.4-1.5-1.8-.8-2.9 .2-.4.6-.5 1.1-.4z";
const CROSS = "M20.4 12l1.4 1.4c.8.9-.1 2.1-1.2 1.6l-.2-.2l-1.4-1.4l-1.4 1.4l-.2.2c-1.1.5-2-.7-1.2-1.6l1.4-1.4l-1.4-1.4l-.2-.2c-.5-1.1.7-2 1.6-1.2l1.4 1.4l1.4-1.4c.9-.8 2.1.1 1.6 1.2l-.2.2l-1.4 1.4z";
const SETTINGS = "M15.2 2.5c.7.2 1.4.6 2 1 3.1 1.8.8 2.3 2.3 4.4 1.1 1.7 2.2.7 2.5 3.2v.9c0 3.7-1.2 2-2.6 4.1-.8 1.3-.1 2.6-.8 3.4-.6.6-1.4 1.1-2 1.4-2.8 1.4-2.3-.4-4.6-.4-2.2 0-1.9 1.7-4.4.5-.7-.4-1.5-.8-2.1-1.4-.9-.9 0-2.2-1-3.6-.5-.7-1.2-.9-1.8-1.4-.9-.7-.7-3.1-.6-4.1 .3-1.7 2.1-1.3 2.8-3.3 .2-.8 0-1.8.3-2.4 .3-.6 1-.9 1.5-1.3 3.5-2.2 2.6 0 5.3 0 1.4 0 2.2-1.1 3.2-1zM11.6 9c-1.3.2-2.4 1.2-2.6 2.6-.1 1 .3 2.1 1.2 2.8 2.8 2.2 6.5-1.7 4-4.5-.7-.7-1.6-.9-2.6-.9z";
const CAPTIONS = "M19.4 4c1.5.3 2.5 1.5 2.6 3v10c-.1 1.7-1.3 2.9-3 3h-14c-1.7-.1-2.9-1.3-3-3v-10c.1-1.8 1.2-2.9 3-3h14h.4zM16 14c-1.4.2-1.3 1.9 0 2h1c1.3-.1 1.3-1.9 0-2h-1zM7 14c-1.4.2-1.3 2 0 2h6c1.3-.1 1.3-1.9 0-2h-6zM11 8c-1.4.2-1.3 2 0 2h6c1.3-.1 1.3-1.9 0-2h-6zM7 8c-1.4.2-1.3 1.9 0 2h1c1.3 0 1.3-1.9 0-2h-1z";
const FULLSCREEN = "M18.5 18.5v-2.5c.2-2 2.8-2 3 0v3c-.1 1.4-1.1 2.4-2.5 2.5h-3c-2-.1-2-2.9 0-3h2.5zM5.5 18.5h2.5c2 .1 2 2.9 0 3h-3c-1.4-.1-2.4-1.1-2.5-2.5v-3c.2-2 2.8-2 3 0v2.5zM18.5 5.5h-2.5c-2-.2-2-2.8 0-3h3c1.4.1 2.4 1.1 2.5 2.5v3c-.1 2-2.9 2-3 0v-2.5zM5.5 5.5v2.5c-.2 2-2.8 2-3 0v-3c.1-1.4 1.1-2.4 2.5-2.5h3c2 .1 2 2.9 0 3h-2.5z";
const FULLSCREEN_EXIT = "M17.5 17.5v2.5c-.2 2-2.8 2-3 0v-3c.1-1.4 1.1-2.4 2.5-2.5h3c2 .1 2 2.9 0 3h-2.5zM6.5 17.5h-2.5c-2-.1-2-2.9 0-3h3c1.4.1 2.4 1.1 2.5 2.5v3c-.2 2-2.8 2-3 0v-2.5zM17.5 6.5h2.5c2 .2 2 2.8 0 3h-3c-1.4-.1-2.4-1.1-2.5-2.5v-3c.1-2 2.9-2 3 0v2.5zM6.5 6.5v-2.5c.1-2 2.9-2 3 0v3c-.1 1.4-1.1 2.4-2.5 2.5h-3c-2-.2-2-2.8 0-3h2.5z";
const CAST = "M19.4 4c1.5.3 2.5 1.5 2.6 3v10c-.1 1.7-1.3 3-3 3h-4.5c-.6-.1-.5-.6-.5-1v-.5c0-4.9-3.5-9.3-8.4-10.3-1.6-.3-3.7.5-3.6-1.2 0-.6.2-1.2.5-1.7 .6-.8 1.5-1.2 2.5-1.3h14h.4zM3.5 13.5c4.6.6 6.3 6.8 3.9 6.5-1.1-.1-1-2.3-1.6-3-1.2-1.7-3-1.1-3.6-1.9-.8-1.1.5-1.7 1.3-1.6zM3.8 17c2.8.7 0 4.6-1.5 2.3-.3-.4-.4-1-.1-1.5 .3-.6.9-.9 1.6-.8zM4.2 10c2.5.3 4.8 1.5 6.3 3.7 3.8 5.5-.5 8.3-.5 4.8v-.6c-.3-1.8-1.1-3.5-2.6-4.6-1.9-1.4-4.7-1-5.2-1.7-1.1-1.4 1.1-1.6 2-1.6z";
const SERVER = "M4 15h16v4c-.046 1.146-.854 1.954-2 2H6c-1.146-.046-1.954-.854-2-2Zm12.771 2.026c-1.274.297-.823 2.246.458 1.948c1.274-.297.823-2.246-.458-1.948m-3 0c-1.274.297-.823 2.246.458 1.948c1.274-.297.823-2.246-.458-1.948M20 13H4V9h16Zm0-6H4V5c.026-.641.293-1.229.819-1.614C5.17 3.129 5.57 3.017 6 3h12c.535.022 1.03.202 1.414.586S19.978 4.465 20 5Z";
const SPEED = "M18.3 4.3l-5 5c-4.6-1.8-6.1 5.6-1.4 5.7 .9 0 1.7-.3 2.3-1 .9-.9.9-2.1.5-3.3l5-5c1.9 2.5 2.8 5.5 2 8.6-.4 1.6-1.2 3.1-2.3 4.4-6.1 6.7-17.1 2.5-17.4-6.4-.1-3.8 2-7.4 5.3-9.1 3.7-2 7.8-1.3 11 1.1zM19.9 13c.1-.7.1-1.3 0-2-2.6 0-2.2 1.6-1.1 2h.2h.9zM4.1 11c-.1.7-.1 1.3 0 2h.9h.2c1.1-.4 1.5-2-1.1-2zM5.7 7.1c1.9 2 3.3.4 1.4-1.4-.5.4-1 .9-1.4 1.4zM11 4.1v.9v.2c.4 1.1 2 1.5 2-1.1-.7-.1-1.3-.1-2 0zM12.2 11c.5.2.8.5.8 1 0 .4-.3.8-.6.9-1.5.7-2-2.1-.2-1.9z";
const ASPECT = "M20.3 4c1 .2 1.6 1 1.7 2v12c-.1 1.1-.9 1.9-2 2h-16c-1.2-.1-1.9-.8-2-2v-12c.1-1.2.8-1.9 2-2h16h.3zM17 15h-2c-1.3.1-1.3 1.9 0 2h3c.5 0 .8-.3 1-.8v-.2v-3c0-1.1-1.6-1.4-2-.2v.2v2zM7 9h2h.2c1.2-.4.9-2-.2-2h-3h-.2c-.5.2-.8.5-.8 1v3c.1 1.3 1.9 1.3 2 0v-2z";
const QUALITY = "M15.77 7.024a1.516 1.516 0 0 1 1.206 1.746a1.516 1.516 0 0 1-1.746 1.206a1.516 1.516 0 0 1-1.206-1.746a1.516 1.516 0 0 1 1.746-1.206m4.554-3.998C21.308 3.186 21.961 4.031 22 5v14c-.022.535-.202 1.03-.586 1.414s-.879.564-1.414.586H4c-.535-.022-1.03-.202-1.414-.586S2.022 19.535 2 19V5c.046-1.146.854-1.954 2-2h16ZM4 5v11.1l5.171-5.171c.432-.378.983-.378 1.415 0l4.242 4.242l1.415-1.414c.432-.378.982-.378 1.414 0L20 16.101V5Z";
const UPLOAD = "M5.5 19.5h13v-3.5c.2-2 2.8-2 3 0v4c-.1 1.4-1.1 2.4-2.5 2.5h-14c-1.4-.1-2.4-1.1-2.5-2.5v-4c.2-2 2.8-2 3 0v3.5zM10.5 7.6l-1.7 1.7c-1.3 1.2-3.2-.2-2.3-1.9l.2-.2l4.2-4.3c.7-.5 1.5-.5 2.2 0l4.2 4.3l.2.2c.9 1.7-1 3.1-2.3 1.9l-1.7-1.7v8.4c-.2 2-2.8 2-3 0v-8.4z";
const FONT = "M5.4 16.5l-1 3c-.6 1.7-3.2 1.1-2.8-1l4.3-13.5c.8-2 3.4-2 4.2 0l4.3 13.5c.4 2.1-2.2 2.7-2.8 1l-1-3h-5.2zM6.3 13.5h3.4l-1.7-5.2l-1.7 5.2zM20.1 20.2c-3.2 1.3-6.6-1.7-5.4-5 .3-.9.9-1.6 1.7-2.1 1.2-.7 2.3-.7 3.7-.3 1.1-.7 2.3-.1 2.4 1.2v5c-.1 1.3-1.3 1.9-2.4 1.2zM17.6 16.9c.2.4.5.6 1 .6 1.3-.2 1.1-2.1-.2-2-.2 0-.5.2-.6.3-.4.4-.3.7-.2 1.1z";
const SEARCH = "M11 5c2.2.3 4 1.7 4.7 3.8 .7 2 .1 4.2-1.4 5.7-3.5 3.3-9.2.8-9.3-3.8 0-1.4.4-2.7 1.3-3.7 1.2-1.5 2.8-2 4.7-2zM17.2 15.8l3.6 3.6c.9 1.1-.3 2.3-1.4 1.4l-3.6-3.6c-3 2-6.4 2.5-9.6.6-2.7-1.6-4.4-4.6-4.2-7.7 .4-7.3 9.3-10.9 14.6-5.5 1.2 1.2 2 2.8 2.3 4.5 .4 2.4-.3 4.7-1.7 6.7zM9.9 4c-2.6.4-5 2.1-5.7 4.8-.5 2.3.1 4.7 1.8 6.4 1.4 1.3 3.2 1.9 5.1 1.8 1-.1 1.9-.4 2.8-.9 4.8-2.9 3.8-10.2-1.6-11.8-.8-.3-1.6-.3-2.4-.3z";
const STAR = "m15.875 7.17l5.428 1.175l.241.077c.807.351.954 1.326.426 1.977l-3.7 4.142l.56 5.525v.253c-.084.876-.965 1.317-1.748 1.016L12 19.096l-5.082 2.239c-.782.301-1.664-.14-1.748-1.016l.001-.253l.559-5.525l-3.7-4.142c-.527-.651-.381-1.626.426-1.977l.241-.077L8.125 7.17l2.795-4.799c.455-.692 1.405-.866 1.996-.224l.164.224Z";
const MINUS = "M19.27 10.524c1.727.312 1.616 2.892-.27 2.976H5c-.717-.032-1.344-.502-1.476-1.23c-.172-.953.543-1.728 1.476-1.77h14Z";

/**
 * How each of its drawings starts, and ours in its place; null is a part that ours
 * does not need. One that VidFast redraws is no longer found, and shows as VidFast made it.
 */
const DRAWINGS = (): readonly (readonly [start: string, ours: string | null])[] => [
  ["M21.4086 9.3", drawn("play")],
  ["M2 6C2 4.11", drawn("pause")],
  ["M14 6C14 4.11", null],
  ["M10.3249 7.82", TEN],
  ["M11.324 1.67", BACK],
  ["M12.676 1.67", FORWARD],
  // The loudspeaker is the same in both; its waves are two parts, its cross one.
  ["M10.9916 3.97", LOUDSPEAKER],
  ["M16.3935 8.20", WAVES],
  ["M19.3247 6.26", null],
  ["M17.2929 9.29", CROSS],
  ["M2 12C2 8.22", CAPTIONS],
  ["M14.2788 2.15", SETTINGS],
  ["M9.94358 1.25", FULLSCREEN],
  ["M17.4776 10.0", SERVER],
  ["M2 20.01L2.01", CAST],
];

// In a square of 32 a chevron is as small as in the app's menus, and a check fills its own, smaller one.
const PLACE = { 16: "scale(.6667)", 32: "translate(5.5px,5.5px) scale(.875)", row: "translate(-2px,-2px) scale(1.5)" };

/** The same in its menus, with the side of the square that VidFast drew each one in. */
const MENU_DRAWINGS = (): readonly (readonly [start: string, ours: string | null, side?: keyof typeof PLACE])[] => [
  ["M17.312 1.93", SPEED],
  ["M2 12C2 8.22", CAPTIONS],
  ["M2 12c0-3.771", ASPECT],
  ["M14.0261 2.25", QUALITY],
  ["M22.25 12.05", FONT],
  ["M11.9428 22", UPLOAD],
  ["M10 3a7 7", SEARCH],
  ["m12.59 20.34", drawn("chevron-right"), 32],
  ["m19.41 20.09", drawn("chevron-left"), 32],
  // Like the app's lists: a check on the one in use, nothing on the others.
  ["M16 20.6667", drawn("check"), "row"],
  ["M26.6666 16C", null],
  ["M16 26.6667", null],
  ["M1.25 12C1.25", drawn("check")],
  ["M16.4375 12.4", null],
  ["M4 8h8M8", drawn("plus"), 16],
];

const menuIcons = (): string => MENU_DRAWINGS().map(([start, ours, side]) =>
  `.vf-menu path[d*="${start}"]{${ours ? `d:path("${ours}");fill:currentColor;stroke:none${side ? `;transform:${PLACE[side]}` : ""}` : "visibility:hidden"}}`).join("") +
  `.vf-menu path[d="M4 8h8"]{d:path("${MINUS}");fill:currentColor;stroke:none;transform:${PLACE[16]}}` +
  // An outline until the server is a favourite.
  `.vf-menu path[d*="M11.109 3.7"]{d:path("${STAR}")}.vf-menu path[d*="M1.25 12C1.25"]{fill:#fff;opacity:1}`;

/** The app's round play button over a paused video; a click there is VidFast's own. */
const centre = (): string => `@media (hover:hover) and (pointer:fine){
.vf-controls:has(.vf-control-bottom .vf-play-button path[d*="M21.4086"])::before{content:"";position:absolute;top:50%;left:50%;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;background:rgba(30,30,32,.62);pointer-events:none}
.vf-controls:has(.vf-control-bottom .vf-play-button path[d*="M21.4086"])::after{content:"";position:absolute;top:50%;left:50%;width:24px;height:24px;margin:-12px 0 0 -11px;background:#fff;clip-path:path("${drawn("play")}");pointer-events:none}
}`;

const icons = (): string => DRAWINGS().map(([start, ours]) =>
  `.vf-button > svg > path[d*="${start}"]{${ours ? `d:path("${ours}");fill:currentColor;stroke:none` : "display:none"}}`).join("") +
  `.vf-button[aria-label="Exit fullscreen"] > svg > path{d:path("${FULLSCREEN_EXIT}")}.vf-button[aria-label="Exit fullscreen"] > svg > path:nth-child(2){display:none}`;

// Its menus open centred over their buttons, which are nearer to the edge than it had them.
const SHAPE = `
.vf-button > svg{color:#fff}
.vf-progress .MuiSlider-thumb{opacity:0}
.vf-progress .MuiSlider-rail{background:rgba(255,255,255,.18);opacity:1}
.vf-title > div:first-child{display:none}
.vf-title{font-size:15px}
.vf-clock{font-size:12px;font-weight:400;font-variant-numeric:tabular-nums}
.vf-progress > div{background:rgba(255,255,255,.3)}
.vf-menu{border:0;box-shadow:inset 0 0 0 .5px rgba(255,255,255,.18),0 12px 32px rgba(0,0,0,.4);backdrop-filter:blur(28px) saturate(180%);scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.3) transparent}
@media (hover:hover) and (pointer:fine){
.vf-controls{background:linear-gradient(to top,rgba(0,0,0,.38) 0,rgba(0,0,0,.22) 54px,rgba(0,0,0,.07) 78px,transparent 98px),linear-gradient(to bottom,rgba(0,0,0,.3),transparent 76px)}
.vf-control-top{padding:12px 12px 0}
.vf-progress:hover .MuiSlider-rail,.vf-progress:hover .MuiSlider-track,.vf-progress:hover > div{height:6px}
.vf-menu{font-size:8.125px;padding:5px}
.vf-menu > div{border-radius:7px}
.vf-menu > div:hover{background:rgba(255,255,255,.1)}
.vf-settings-button .vf-menu > div > div > div:nth-child(2){font-size:13px;font-weight:400;color:rgba(255,255,255,.55)}
.vf-button{border-radius:50%}
.vf-control-shelf{height:auto;padding:0 14px 6px}
.vf-control-bottom{height:48px}
.vf-settings-button .vf-menu{translate:calc(57px - 50%) 0}
.vf-subtitles-button .vf-menu{translate:calc(95px - 50%) 0}
.vf-button:hover{background:rgba(255,255,255,.14)}
.vf-control-bottom > .vf-button,.vf-corner .vf-button{box-sizing:border-box;width:36px;height:36px;padding:8px;margin:0 1px!important}
.vf-control-bottom > .vf-button > svg,.vf-corner .vf-button > svg{width:20px;height:20px}
}`;

/** The message that dresses it. WebKit can't swap a drawing from a stylesheet, so the icons stay VidFast's there. */
export function vidfastStyle(): Record<string, unknown> {
  const swaps = typeof CSS !== "undefined" && CSS.supports?.("d", 'path("M0 0")');
  return { command: "setStyle", css: SHAPE + centre() + (swaps ? icons() + menuIcons() : "") };
}
