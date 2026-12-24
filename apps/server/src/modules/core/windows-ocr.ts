import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { renderRelayPdfPages } from "./relay-pdf.js";

// Static script only. The picture goes down stdin, never into a command line.
const script = String.raw`$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter,Windows.Foundation,ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language,Windows.Foundation,ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' } | Select-Object -First 1
function AwaitResult($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  return $task.GetAwaiter().GetResult()
}
$stream = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
$writer = [Windows.Storage.Streams.DataWriter]::new($stream)
$writer.WriteBytes([Convert]::FromBase64String([Console]::ReadLine()))
$null = AwaitResult $writer.StoreAsync() ([uint32])
$null = $writer.DetachStream()
$writer.Dispose()
$stream.Seek(0)
$decoder = AwaitResult ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
if ($decoder.PixelWidth -gt 10000 -or $decoder.PixelHeight -gt 10000 -or ($decoder.PixelWidth * $decoder.PixelHeight) -gt 25000000) { throw 'Image too large' }
$bitmap = AwaitResult $decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied) ([Windows.Graphics.Imaging.SoftwareBitmap])
$lines = @{}
foreach ($lang in @('zh-Hans-CN','en-US','en-GB')) {
  if ($lang -eq 'en-GB' -and $lines.ContainsKey('en')) { continue }
  $reader = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new($lang))
  if (!$reader) { continue }
  $result = AwaitResult $reader.RecognizeAsync($bitmap) ([Windows.Media.Ocr.OcrResult])
  $lines[$lang.Substring(0,2)] = @($result.Lines | ForEach-Object { $_.Text })
}
[Console]::WriteLine((ConvertTo-Json -InputObject $lines -Compress))
$bitmap.Dispose()
$stream.Dispose()`;
const encoded = Buffer.from(script, "utf16le").toString("base64");

export function mergeOcrLines(zh: string[], en: string[]): string {
  const chinese = zh.some((line) => /\p{Script=Han}/u.test(line));
  const lines = chinese ? zh : en.length ? en : zh;
  return lines
    .map((line, i) => {
      if (!chinese) return line;
      const english = zh.length === en.length ? en[i] : undefined;
      if (!/\p{Script=Han}/u.test(line) && english) return english;
      return line
        .normalize("NFKC")
        .replace(/(?<=\d)\s+(?=[年月日])/gu, "")
        .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, "")
        .replace(
          /(\d+)\s*[·•,]\s*(\d+)/g,
          (raw, whole: string, fraction: string) =>
            en.some((value) =>
              value.split(/[^0-9.]/).includes(whole + "." + fraction),
            )
              ? whole + "." + fraction
              : raw,
        )
        .replace(/(\d)\s*:\s*(\d)/g, "$1:$2");
    })
    .join("\n")
    .trim();
}

async function recognize(bytes: Buffer): Promise<string> {
  const system = process.env.SystemRoot ?? "C:\\Windows";
  const exe = resolve(system, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const raw = await new Promise<string>((done, fail) => {
    const child = execFile(
      exe,
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      {
        windowsHide: true,
        timeout: 45000,
        maxBuffer: 2_000_000,
        env: { SystemRoot: system, TEMP: tmpdir(), TMP: tmpdir() },
      },
      (error, stdout) =>
        error ? fail(new Error("WINDOWS_OCR_FAILED")) : done(stdout),
    );
    child.stdin?.on("error", () => fail(new Error("WINDOWS_OCR_FAILED")));
    child.stdin?.end(bytes.toString("base64") + "\n");
  });
  const lines = JSON.parse(raw) as { zh?: string[]; en?: string[] };
  if (!lines.zh && !lines.en) throw new Error("WINDOWS_OCR_LANGUAGE_MISSING");
  return mergeOcrLines(lines.zh ?? [], lines.en ?? []);
}

export async function readWindowsOcr(input: {
  base64: string;
  mediaType: string;
}): Promise<string> {
  if (process.platform !== "win32")
    throw new Error("WINDOWS_OCR_NOT_CONNECTED");
  let bytes: Buffer = Buffer.from(input.base64, "base64");
  if (input.mediaType === "image/webp") {
    const image = await loadImage(bytes);
    if (image.width * image.height > 25_000_000)
      throw new Error("WINDOWS_OCR_IMAGE_TOO_LARGE");
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    bytes = canvas.toBuffer("image/png");
  }
  if (input.mediaType !== "application/pdf") {
    const text = await recognize(bytes);
    if (!text) throw new Error("WINDOWS_OCR_NO_TEXT");
    return "[page 1]\n" + text;
  }
  const dir = await mkdtemp(resolve(tmpdir(), "vaenyx-ocr-"));
  try {
    const paths = await renderRelayPdfPages(bytes, dir);
    const pages: string[] = [];
    for (const path of paths) {
      const text = await recognize(await readFile(path));
      if (!text)
        throw new Error("WINDOWS_OCR_NO_TEXT_PAGE_" + (pages.length + 1));
      pages.push("[page " + (pages.length + 1) + "]\n" + text);
    }
    return pages.join("\n\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
