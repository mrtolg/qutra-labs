import { describe, expect, it } from "vitest";
import { extractFacts, factOccursIn, type Fact } from "./facts";

const values = (sentence: string) => extractFacts(sentence).map((f) => `${f.kind}:${f.value}`);

describe("port numbers in the six drafting languages", () => {
  const ports = (sentence: string) =>
    extractFacts(sentence)
      .filter((fact) => fact.kind === "port")
      .map((fact) => fact.value);

  it.each([
    ["Ports 22, 80 and 3389 are open.", ["22", "80", "3389"]],
    ["3389 numaralı port dışarıya açık.", ["3389"]],
    ["Sunucu 80 ve 3389 numaralı portlarda dinliyor.", ["80", "3389"]],
    ["Hizmet 8080 portunda çalışıyor.", ["8080"]],
    ["Port 80 ve 3389 açık.", ["80", "3389"]],
    ["Die Ports 80 und 3389 sind offen.", ["80", "3389"]],
    ["Les ports 80 et 3389 sont ouverts.", ["80", "3389"]],
    ["El puerto 3389 está abierto.", ["3389"]],
    ["Los puertos 80 y 3389 están abiertos.", ["80", "3389"]],
    ["La porta 3389 è aperta.", ["3389"]],
    ["Le porte 80 e 3389 sono aperte.", ["80", "3389"]],
  ])("%s", (sentence, expected) => {
    expect(ports(sentence)).toEqual(expected);
  });

  it("does not take a count of ports for a port", () => {
    expect(ports("The scan found 3 ports open and 997 ports closed.")).toEqual([]);
    expect(ports("Taramada 3 port açık, 997 port kapalı bulundu.")).toEqual([]);
    expect(ports("3 portun açık olduğu görüldü.")).toEqual([]);
  });
});

describe("extractFacts", () => {
  it.each<[string, string[]]>([
    // Prose with no checkable identifier has no hard fact.
    ["The server discloses its version.", []],
    ["An attacker could read arbitrary files on the host.", []],
    ["Disable directory listing and restrict access to administrative pages.", []],
    ["The TCP/IP stack and/or the web server answer slowly.", []],
    ["Sunucu, sürüm bilgisini açıkça gösteriyor.", []],
    ["Cross-Site Scripting lets an attacker run script in a victim's browser.", []],
    ["e.g. the login form, i.e. the main entry point.", []],

    // The spec's own example: three facts.
    ["Apache 2.4.49 is exposed on 10.0.5.12:8080", ["version:2.4.49", "ip:10.0.5.12", "port:8080"]],

    // nmap service lines.
    ["22/tcp open ssh OpenSSH 8.2p1 Ubuntu 4ubuntu0.5", ["port:22/tcp", "version:8.2p1", "version:0.5"]],
    ["Ports 80, 443 and 8443 are open.", ["port:80", "port:443", "port:8443"]],
    ["The service on port 3306 accepts remote logins.", ["port:3306"]],

    // HTTP headers.
    ["The X-Powered-By header reveals PHP/7.4.3.", ["header:X-Powered-By", "version:7.4.3"]],
    ["Responses lack Strict-Transport-Security and Content-Security-Policy.", [
      "header:Strict-Transport-Security",
      "header:Content-Security-Policy",
    ]],
    ["The x-frame-options header is missing.", ["header:x-frame-options"]],

    // TLS output.
    ["The endpoint still accepts TLSv1.0 with TLS_RSA_WITH_3DES_EDE_CBC_SHA.", ["version:1.0"]],
    ["The certificate for mail.example.org expired.", ["host:mail.example.org"]],

    // URLs, paths and names.
    ["https://app.example.com/admin/login?next=/ returns 200.", ["url:https://app.example.com/admin/login?next=/"]],
    ["The file /etc/passwd was read through /cgi-bin/.%2e/.", ["path:/etc/passwd", "path:/cgi-bin/.%2e/"]],
    ["A copy sits at C:\\inetpub\\wwwroot\\web.config.", ["path:C:\\inetpub\\wwwroot\\web.config"]],
    ["Mail goes to admin@example.com.", ["email:admin@example.com"]],
    ["The backup host is db01.corp.example.net:5432.", ["host:db01.corp.example.net", "port:5432"]],

    // Addresses.
    ["The service listens on 2001:db8::1 and [fe80::1]:8443.", ["ip:2001:db8::1", "ip:fe80::1", "port:8443"]],
    ["Loopback ::1 answers too.", ["ip:::1"]],
    ["The subnet 10.0.0.0/24 is in scope.", ["ip:10.0.0.0/24"]],
    ["The scan ran at 10:30:00 and lasted 12 minutes.", []],
    ["Address 999.1.1.1 is not an IP.", ["version:999.1.1.1"]],

    // Identifiers.
    ["This is CVE-2021-41773.", ["cve:CVE-2021-41773"]],
    ["The binary hash is d41d8cd98f00b204e9800998ecf8427e.", ["hash:d41d8cd98f00b204e9800998ecf8427e"]],

    // Backticks and quotes are taken whole.
    ["The banner reads `nginx 1.18.0`.", ["quoted:nginx 1.18.0"]],
    ["The cookie \"session\" lacks the Secure flag.", ["quoted:session"]],
    ["The user's 'guest' account has no password.", ["quoted:guest"]],
  ])("%s", (sentence, expected) => {
    expect(values(sentence)).toEqual(expected);
  });

  it("does not report the same fact twice", () => {
    expect(values("10.0.5.12 and 10.0.5.12 again")).toEqual(["ip:10.0.5.12"]);
  });
});

describe("factOccursIn", () => {
  const fact = (kind: Fact["kind"], value: string): Fact => ({ kind, value });

  it.each<[Fact, string, boolean]>([
    [fact("version", "2.4.49"), "Server: Apache/2.4.49 (Unix)", true],
    [fact("version", "2.4.4"), "Server: Apache/2.4.49 (Unix)", false],
    [fact("version", "4.49"), "Server: Apache/2.4.49 (Unix)", false],
    [fact("version", "1.2"), "TLSv1.2 accepted", true],
    [fact("ip", "10.0.5.1"), "Nmap scan report for 10.0.5.12", false],
    [fact("ip", "10.0.5.12"), "Nmap scan report for 10.0.5.12.", true],
    [fact("port", "8080"), "http://10.0.5.12:8080/", true],
    [fact("port", "443/tcp"), "PORT STATE SERVICE\n443/tcp open https", true],
    [fact("port", "443/tcp"), "port 443 is filtered", true],
    [fact("port", "80"), "8080/tcp open http-proxy", false],
    [fact("host", "example.com"), "Host: www.example.com", true],
    [fact("host", "ample.com"), "Host: www.example.com", false],
    [fact("header", "Strict-Transport-Security"), "strict-transport-security: max-age=0", true],
    [fact("path", "/admin"), "GET /administrator HTTP/1.1", false],
    [fact("path", "/admin"), "GET /admin/login HTTP/1.1", true],
    [fact("quoted", "nginx 1.18.0"), "Server: nginx/1.18.0", false],
    [fact("quoted", "nginx  1.18.0"), "banner: NGINX 1.18.0", true],
    [fact("ip", "2001:DB8::1"), "inet6 2001:db8::1/64", true],
  ])("%o in %s is %s", (f, text, expected) => {
    expect(factOccursIn(f, text)).toBe(expected);
  });
});
