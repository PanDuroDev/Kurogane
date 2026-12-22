/**
 * Pictures kept in memory as Blob URLs, up to a total size: the one used
 * longest ago is let go first, and comes back from the device when asked for.
 * Counted in bytes, since a cover can weigh twenty times as much as another.
 */
export class PictureCache {
  private readonly kept = new Map<string, { url: string; size: number }>();
  private bytes = 0;

  constructor(private readonly maxBytes: number) {}

  /** The picture's URL, without marking it as used (for a render). */
  peek(src: string): string | undefined {
    return this.kept.get(src)?.url;
  }

  /** The picture's URL, marked as the last one used. */
  use(src: string): string | undefined {
    const picture = this.kept.get(src);
    if (!picture) return undefined;
    this.kept.delete(src);
    this.kept.set(src, picture);
    return picture.url;
  }

  add(src: string, image: Blob): string {
    this.forget(src);
    const url = URL.createObjectURL(image);
    this.kept.set(src, { url, size: image.size });
    this.bytes += image.size;
    for (const oldest of this.kept.keys()) {
      if (this.bytes <= this.maxBytes || oldest === src) break;
      this.forget(oldest);
    }
    return url;
  }

  forget(src: string): void {
    const picture = this.kept.get(src);
    if (!picture) return;
    this.kept.delete(src);
    this.bytes -= picture.size;
    URL.revokeObjectURL(picture.url);
  }
}
