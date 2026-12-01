import { describe, expect, it } from "vitest";
import { maskForReport } from "./mask";

const masks = (text: string) => maskForReport(text, "[hidden]");

describe("maskForReport", () => {
  it("hides coordinates and the folders of a path, keeping its last part", () => {
    const masked = masks(
      "at 41.008200, 28.978400 in C:\\Users\\Jane Doe\\Desktop\\x.exe and \\\\srv\\share\\dir\\y.txt; v 1.2, 3.4",
    );
    expect(masked.text).toBe("at [hidden] in …\\x.exe and …\\y.txt; v 1.2, 3.4");
    expect(masked).toMatchObject({ locations: 1, paths: 2 });
  });

  it("hides JSON-escaped and forward-slash paths and home folders", () => {
    const masked = masks('"C:\\\\Users\\\\bob\\\\a.txt" file:///C:/Users/bob/b.txt /home/bob/c.txt');
    expect(masked.text).toBe('"…\\a.txt" file:///…/b.txt …/c.txt');
    expect(masked.paths).toBe(3);
  });

  it("keeps the words around a path, and two paths on a line apart", () => {
    expect(masks("Copies C:\\Windows\\cmd.exe to D:\\tmp\\cmd.exe").text).toBe("Copies …\\cmd.exe to …\\cmd.exe");
    expect(masks("C:\\x\\a.exe signed; see CI/CD").text).toBe("…\\a.exe signed; see CI/CD");
  });

  it("keeps an apostrophe inside a folder name, so none of the name is left", () => {
    expect(masks("C:\\Users\\O'Brien\\Desktop\\case.pcap").text).toBe("…\\case.pcap");
    expect(masks('"C:\\\\Users\\\\O\'Brien\\\\Desktop\\\\case.pcap"').text).toBe('"…\\case.pcap"');
    expect(masks("/home/o'brien/case.pcap").text).toBe("…/case.pcap");
    // A quote around a path still ends it.
    expect(masks("open 'C:\\x\\a.exe' now").text).toBe("open '…\\a.exe' now");
  });

  it("hides a user's folder even when it ends the path", () => {
    expect(masks("profile C:\\Users\\bob").text).toBe("profile …\\…");
    expect(masks("HOME=/home/bob").text).toBe("HOME=…/…");
    // A URL's path is not a folder on this machine.
    expect(masks("https://api.example/Users/42/orders").text).toBe("https://api.example/Users/42/orders");
  });

  it("hides the other ways a location is written", () => {
    for (const text of [
      "41.0082° N, 28.9784° E",
      "GPS Position : 41 deg 0' 29.52\" N, 28 deg 58' 42.24\" E",
      '{"lat": 41.0082, "lon": 28.9784}',
      "GPS Latitude : 41.0082",
    ]) {
      const masked = masks(text);
      expect(masked.text, text).not.toMatch(/41|28\.9784|28 deg/);
      expect(masked.locations, text).toBeGreaterThan(0);
    }
    // Out of range for a latitude: not a location.
    expect(masks("ratio 123.4567, 200.1234").text).toBe("ratio 123.4567, 200.1234");
  });
});
