/* Masking for a report that leaves the machine: locations and the folders
   of a path. Every pattern is linear: bounded repeats, no nested ambiguity. */

/** Degrees, minutes and seconds with a hemisphere: 41 deg 0' 29.52" N. */
const DMS = /\d{1,3}\s*(?:°|deg)\s*\d{1,2}\s*['′]\s*\d{1,2}(?:\.\d+)?\s*(?:"|″|'')?\s*[NSEWnsew]\b/g;
/** Decimal degrees with the degree sign: 41.0082° N, 28.9784° E. */
const DEGREES =
  /-?\d{1,3}(?:\.\d+)?\s*°\s*[NSns]?\s*,?\s*-?\d{1,3}(?:\.\d+)?\s*°\s*[EWew]?/g;
/** A named latitude or longitude: "lat": 41.0082, GPS Latitude : 41.0082. */
const NAMED =
  /((?:"?\b(?:lat|latitude|lon|lng|longitude)"?\s*[:=]\s*)|(?:\bGPS\s*(?:Latitude|Longitude|Position|Coordinates)\s*[:=]\s*))-?\d{1,3}(?:\.\d+)?/gi;
/** A decimal pair, as a photo's GPS reads: 41.008200, 28.978400 (a
    sentence's full stop may follow it, a further digit may not). */
const PAIR = /(?<!\d)(?<!\d\.)(-?\d{1,3}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})(?!\.?\d)/g;

/** One path part: no separators, and nothing that ends a path in prose
    (a colon, a semicolon, a quote). An apostrophe inside a name (O'Brien)
    belongs to it; one that opens or closes the path does not. */
const WORD = String.raw`[^\\/\s"'<>|*?:;]+(?:'[^\\/\s"'<>|*?:;]+)*`;
/** A Windows folder or file name: up to four words with single spaces
    (Program Files, Jane Doe), but never a word that starts the next drive. */
const NAME = String.raw`${WORD}(?: (?![A-Za-z]:)${WORD}){0,3}`;
/** A Windows path with at least one folder: a drive or a UNC share, with \
    (doubled in JSON text) or / as separators. */
const WINDOWS_PATH = new RegExp(
  String.raw`(?:\b[A-Za-z]:[\\/]+|\\\\)(?:${NAME}[\\/]+)+(?:${NAME})?`,
  "g",
);
/** A Linux or macOS home path, not inside a URL: /home/bob/notes.txt. */
const HOME_PATH = new RegExp(String.raw`(?<![\w.-])\/(?:home|Users)\/${WORD}(?:\/${WORD})*\/?`, "g");
/** Folders that hold one user's things: the name after them is the user. */
const USER_ROOTS = /^(?:users|home|documents and settings)$/i;

/** A path as the report shows it: its last part only, unless that part is
    a user's own folder, which goes too. */
function maskPath(path: string): string {
  const separator = path.includes("\\") ? "\\" : "/";
  const parts = path.split(/[\\/]+/);
  const last = parts[parts.length - 1] ?? "";
  const userFolder = USER_ROOTS.test(parts[parts.length - 2] ?? "");
  return `…${separator}${last && !userFolder ? last : "…"}`;
}

/** Mask locations and folder paths in one piece of text. A path keeps its
    last part (usually the file name); the folders before it can name the
    person who ran the tool. */
export function maskForReport(
  text: string,
  hidden: string,
): { text: string; locations: number; paths: number } {
  let locations = 0;
  let paths = 0;
  const location = () => {
    locations += 1;
    return hidden;
  };
  const masked = text
    .replace(DMS, location)
    .replace(DEGREES, location)
    .replace(NAMED, (_match, key: string) => `${key}${location()}`)
    .replace(PAIR, (match, lat: string, lon: string) =>
      Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180 ? location() : match,
    )
    .replace(WINDOWS_PATH, (path) => {
      paths += 1;
      return maskPath(path);
    })
    .replace(HOME_PATH, (path) => {
      paths += 1;
      return maskPath(path);
    });
  return { text: masked, locations, paths };
}
