// Public, reversible address locator. Never a grant, identity or secret.
// The order and alphabet are on-wire values. Never reorder them.
const machines = [
  "vaenyx",
  "vaenyx-home",
  "mini-pc",
  "minipc",
  "pc",
  "home",
  "desktop",
];
const ports = ["", ":8443", ":10000"];
const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz-.";
const radix = BigInt(alphabet.length);
const label = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const host = new RegExp(
  "^https://(" + label + ")\\.(" + label + ")\\.ts\\.net(:8443|:10000)?$",
);

// Common hostnames on default tailnets take about a dozen digits.
// Other names retain every character. No online directory or hash collisions.
export function computerNumber(address) {
  if (typeof address !== "string" || address.length > 160) return null;
  const parts = host.exec(address);
  if (!parts || parts[0] !== address) return null;
  const [, machine, network, port = ""] = parts;
  const tag = machines.indexOf(machine);
  let packed;
  if (tag >= 0 && /^tail[a-f0-9]{1,16}$/.test(network)) {
    packed = BigInt("0x1" + network.slice(4)) * 8n + BigInt(tag);
  } else {
    packed = 1n;
    for (const char of machine + "." + network)
      packed = packed * radix + BigInt(alphabet.indexOf(char));
    packed = packed * 8n + 7n;
  }
  const digits = packed * 3n + BigInt(ports.indexOf(port));
  // A two-digit check catches typing errors. It does not authenticate a host.
  return String(digits) + String(digits % 97n).padStart(2, "0");
}

export function computerAddress(input) {
  if (typeof input !== "string" || input.length > 300) return null;
  const code = input.replace(/[ -]/g, "");
  if (!/^[1-9][0-9]{3,209}$/.test(code)) return null;
  const digits = BigInt(code.slice(0, -2));
  if (digits % 97n !== BigInt(code.slice(-2))) return null;
  const port = ports[Number(digits % 3n)];
  const packed = digits / 3n;
  const tag = Number(packed % 8n);
  let value = packed / 8n,
    name = "";
  if (tag === 7) {
    while (value > 1n) {
      name = alphabet[Number(value % radix)] + name;
      value /= radix;
    }
    if (value !== 1n) return null;
  } else {
    const encoded = value.toString(16);
    if (!encoded.startsWith("1")) return null;
    name = machines[tag] + ".tail" + encoded.slice(1);
  }
  const address = "https://" + name + ".ts.net" + port;
  return computerNumber(address) === code ? address : null;
}
