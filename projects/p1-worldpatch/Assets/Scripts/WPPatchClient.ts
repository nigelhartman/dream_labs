// WorldPatch server client: POST /patch as multipart/form-data built by hand.
// The API key is attached as a header and is never logged or shown.

export interface PatchIntrinsics {
  width: number
  height: number
  fx: number
  fy: number
  cx: number
  cy: number
}

export interface PatchResponse {
  id: string
  spz_url: string
  splat_count?: number
  intrinsics?: PatchIntrinsics
  bounds_m?: {min: number[]; max: number[]}
  timings_s?: {[k: string]: number}
  effective_prompt?: string
  [k: string]: any
}

export interface PatchRequest {
  jpeg: Uint8Array
  prompt: string
  audio?: Uint8Array // WAV; when present the server transcribes it (language below) and prefers that text
  maxSplats: number
  focalPx: number // 0 = let the server decide
  jobId?: string // lets the lens poll /files/<jobId>_edited.jpg before the splat is ready
}

/** UTF-8 encode (no TextEncoder in the Lens runtime). */
/** What the lens sends to POST /dreams (the files stay where /patch put them). */
export interface SavedDreamIn {
  job_id: string
  lat: number
  lon: number
  accuracy_m: number
  prompt: string
  spz_url: string
  image_url: string // the dreamed picture
  kx: number // splat placement (same as when it landed)
  ky: number
  depth_cm: number
}

/** A saved dream as GET /dreams/near returns it. */
export interface SavedDream extends SavedDreamIn {
  id: string
  created_at: string // ISO time
  distance_m: number // from the query point
}

export function utf8(str: string): Uint8Array {
  const out: number[] = []
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(i + 1)
      if (c2 >= 0xdc00 && c2 <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00)
        i++
      }
    }
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return new Uint8Array(out)
}

/** Builds a multipart/form-data body. Returns the bytes and the content-type header value. */
export function buildMultipart(
  fields: {name: string; value: string}[],
  files: {name: string; filename: string; contentType: string; data: Uint8Array}[]
): {body: Uint8Array; contentType: string} {
  const boundary = "----WorldPatch" + Math.floor(Math.random() * 1e12).toString(16) + Date.now().toString(16)
  const chunks: Uint8Array[] = []
  for (const f of fields) {
    chunks.push(utf8(`--${boundary}\r\nContent-Disposition: form-data; name="${f.name}"\r\n\r\n${f.value}\r\n`))
  }
  for (const f of files) {
    chunks.push(
      utf8(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.name}"; filename="${f.filename}"\r\n` +
          `Content-Type: ${f.contentType}\r\n\r\n`
      )
    )
    chunks.push(f.data)
    chunks.push(utf8("\r\n"))
  }
  chunks.push(utf8(`--${boundary}--\r\n`))
  let len = 0
  for (const c of chunks) len += c.length
  const body = new Uint8Array(len)
  let off = 0
  for (const c of chunks) {
    body.set(c, off)
    off += c.length
  }
  return {body, contentType: "multipart/form-data; boundary=" + boundary}
}

export class PatchClient {
  constructor(
    private internet: InternetModule,
    private baseUrl: string,
    private apiKey: string
  ) {}

  /** Absolute URL for a server-relative path such as "/files/<id>.spz". */
  resolve(pathOrUrl: string): string {
    if (pathOrUrl.indexOf("http://") === 0 || pathOrUrl.indexOf("https://") === 0) return pathOrUrl
    const base = this.baseUrl.replace(/\/+$/, "")
    return base + (pathOrUrl.charAt(0) === "/" ? "" : "/") + pathOrUrl
  }

  /**
   * POST /patch. Rejects with a readable message on network errors, non-200 status or bad JSON.
   * `uploadBytes` is filled in for timing logs.
   */
  async postPatch(req: PatchRequest): Promise<{json: PatchResponse; uploadBytes: number}> {
    const fields = [
      {name: "prompt", value: req.prompt},
      {name: "max_splats", value: String(req.maxSplats)},
      {name: "max_depth_m", value: "30"},
      {name: "ambient_bg", value: "1"}, // server makes a looping soundscape: /files/<job>_ambient.wav
      {name: "ambient_seconds", value: "10"} // big halls: 10 m cut away the back of dreams (12-10 playground hole)
    ]
    if (req.focalPx > 0) fields.push({name: "focal_px", value: req.focalPx.toFixed(2)})
    if (req.jobId) fields.push({name: "job_id", value: req.jobId})
    const files = [{name: "image", filename: "capture.jpg", contentType: "image/jpeg", data: req.jpeg}]
    if (req.audio && req.audio.length > 0) {
      files.push({name: "audio", filename: "prompt.wav", contentType: "audio/wav", data: req.audio})
      fields.push({name: "language", value: "en"})
    }
    const mp = buildMultipart(fields, files)

    let resp: Response
    try {
      resp = await this.internet.fetch(this.resolve("/patch"), {
        method: "POST",
        body: mp.body,
        headers: {
          "Content-Type": mp.contentType,
          "X-API-Key": this.apiKey,
          Accept: "application/json"
        }
      })
    } catch (e) {
      throw new Error("Network error: " + e)
    }
    const text = await resp.text()
    if (resp.status !== 200) {
      let detail = text
      try {
        const j = JSON.parse(text)
        if (j && j.detail) detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail)
      } catch (_) {
        // not JSON
      }
      const hint = resp.status === 401 || resp.status === 403 ? " (API key rejected)" : ""
      throw new Error("Server error " + resp.status + hint + ": " + detail.substring(0, 140))
    }
    let json: PatchResponse
    try {
      json = JSON.parse(text) as PatchResponse
    } catch (e) {
      throw new Error("Bad JSON from server: " + text.substring(0, 100))
    }
    if (!json.spz_url) throw new Error("Server response has no spz_url")
    return {json, uploadBytes: mp.body.length}
  }

  /** POST /dreams: pins a finished dream at a GPS spot so others nearby can find it (see DREAM-MAP-API.md). */
  async saveDream(d: SavedDreamIn): Promise<SavedDream> {
    return (await this.json("POST", "/dreams", d)) as SavedDream
  }

  /** GET /dreams/near: saved dreams within radiusM metres of a GPS spot, nearest first. */
  async nearbyDreams(lat: number, lon: number, radiusM: number): Promise<SavedDream[]> {
    const q = "?lat=" + lat.toFixed(6) + "&lon=" + lon.toFixed(6) + "&radius_m=" + Math.round(radiusM)
    const j = (await this.json("GET", "/dreams/near" + q, null)) as {dreams: SavedDream[]}
    return j && j.dreams ? j.dreams : []
  }

  private async json(method: string, path: string, body: object | null): Promise<object> {
    const headers: {[k: string]: string} = {"X-API-Key": this.apiKey, Accept: "application/json"}
    // the Lens fetch rejects body: undefined ("Incorrect argument type"): only set it when there is one
    const init: {method: string; headers: {[k: string]: string}; body?: string} = {method, headers}
    if (body) {
      headers["Content-Type"] = "application/json"
      init.body = JSON.stringify(body)
    }
    let resp: Response
    try {
      resp = await this.internet.fetch(this.resolve(path), init)
    } catch (e) {
      throw new Error("Network error: " + e)
    }
    const text = await resp.text()
    if (resp.status !== 200) throw new Error(method + " " + path.split("?")[0] + ": HTTP " + resp.status + " " + text.substring(0, 100))
    try {
      return JSON.parse(text)
    } catch (e) {
      throw new Error("Bad JSON from " + path.split("?")[0])
    }
  }

  /** GET a server file (e.g. the .spz) with the API key header; returns raw bytes. */
  async downloadBytes(pathOrUrl: string): Promise<Uint8Array> {
    let resp: Response
    try {
      resp = await this.internet.fetch(this.resolve(pathOrUrl), {
        method: "GET",
        headers: {"X-API-Key": this.apiKey}
      })
    } catch (e) {
      throw new Error("Download network error: " + e)
    }
    if (resp.status !== 200) throw new Error("Download failed: HTTP " + resp.status)
    return await resp.bytes()
  }
}
