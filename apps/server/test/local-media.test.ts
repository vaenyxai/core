import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  localMediaPort,
  requestLocalMedia,
} from "../src/modules/core/local-media.js";
import { getVisionStatus, describeImage } from "../src/modules/core/vision.js";
import {
  getVoiceStatus,
  getVoiceOutput,
  synthesizeSpeech,
  readVoiceAudio,
  transcribeVoice,
} from "../src/modules/core/voice.js";
import { readEnginePair, writeEngineChoice } from "../src/modules/models/engine-slots.js";
import { writeProviderConnections } from "../src/modules/models/connections.js";
import { normalizeEngineConnections } from "../src/modules/models/provider-settings.js";

let dir: string;
const choice = { provider: "local-media", model: "fixture-model" };
const send = vi.fn();
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vaenyx-media-test-"));
  vi.stubEnv("VAENYX_LOCAL_MEDIA_PORT", "43210");
  vi.stubGlobal("fetch", send);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  send.mockReset();
  rmSync(dir, { recursive: true, force: true });
});
it("preserves explicit local engines during startup repair even with a missing port", () => {
  const slots = ["voice", "vision", "voiceOutput"] as const;
  for (const slot of slots) writeEngineChoice(dir, slot, "primary", choice);
  for (const port of ["", "3313"]) {
    vi.stubEnv("VAENYX_LOCAL_MEDIA_PORT", port);
    normalizeEngineConnections({ secretsDirectory: dir });
    for (const slot of slots) {
      expect(readEnginePair(dir, slot).primary).toEqual(choice);
    }
    expect(getVisionStatus(dir).connected).toBe(Boolean(port));
    expect(getVoiceStatus(dir).connected).toBe(Boolean(port));
    expect(getVoiceOutput(dir, dir).connected).toBe(Boolean(port));
  }
  expect(send).not.toHaveBeenCalled();
});

it("requires both an explicit selection and a numeric loopback port", async () => {
  expect(getVisionStatus(dir).connected).toBe(false);
  expect(getVoiceStatus(dir).connected).toBe(false);
  expect(getVoiceOutput(dir, dir).connected).toBe(false);
  writeEngineChoice(dir, "vision", "primary", choice);
  for (const bad of [
    "",
    "443",
    "99999",
    "04231",
    "9000/path",
    "9000@other.host",
    "http://other.host",
  ]) {
    vi.stubEnv("VAENYX_LOCAL_MEDIA_PORT", bad);
    expect(localMediaPort()).toBeNull();
    expect(getVisionStatus(dir).connected).toBe(false);
    await expect(requestLocalMedia(choice, "vision", {})).rejects.toThrow(
      "NOT_CONFIGURED",
    );
  }
  expect(send).not.toHaveBeenCalled();
});
it("sends only the selected payload to the configured loopback worker and verifies the model", async () => {
  writeEngineChoice(dir, "vision", "primary", choice);
  expect(getVisionStatus(dir).provider).toBe("local-media");
  send.mockResolvedValueOnce(
    Response.json({ model: choice.model, text: "triangle" }),
  );
  const picture = await describeImage(
    dir,
    Buffer.from("example"),
    "image/png",
    "en",
  );
  expect(picture.value).toBe("triangle");
  expect(picture.note).toEqual(choice);
  const [url, opts] = send.mock.calls[0];
  expect(url).toBe("http://127.0.0.1:43210/vision");
  expect(opts.redirect).toBe("error");
  expect(opts.headers).toEqual({ "content-type": "application/json" });
  expect(Object.keys(JSON.parse(opts.body)).sort()).toEqual([
    "data",
    "mimeType",
    "model",
    "prompt",
  ]);
  send.mockResolvedValueOnce(
    Response.json({ model: "other", text: "incorrect" }),
  );
  await expect(
    describeImage(dir, Buffer.from("png"), "image/png", "en"),
  ).rejects.toThrow("MODEL_MISMATCH");
});
it("does not send recordings when disabled or fall back on a failed transcription", async () => {
  await expect(
    transcribeVoice(dir, Buffer.from("a"), "audio/webm"),
  ).rejects.toThrow("VOICE_NOT_CONNECTED");
  expect(send).not.toHaveBeenCalled();
  writeEngineChoice(dir, "voice", "primary", choice);
  expect(getVoiceStatus(dir).model).toBe(choice.model);
  send.mockResolvedValueOnce(
    Response.json({ model: choice.model, text: "Hello" }),
  );
  expect(await transcribeVoice(dir, Buffer.from("a"), "audio/webm")).toBe(
    "Hello",
  );
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(
    transcribeVoice(dir, Buffer.from("a"), "audio/webm"),
  ).rejects.toThrow("503");
  expect(send).toHaveBeenCalledTimes(2);
});
it("keeps spoken replies in the normal audio store and rejects invalid data", async () => {
  writeEngineChoice(dir, "voiceOutput", "primary", choice);
  expect(getVoiceOutput(dir, dir)).toMatchObject({
    engine: "local",
    connected: true,
    voice: choice.model,
  });
  const wave = Buffer.alloc(60);
  wave.write("RIFF");
  wave.write("WAVE", 8);
  send.mockResolvedValueOnce(
    Response.json({ model: choice.model, wav: wave.toString("base64") }),
  );
  const spoken = await synthesizeSpeech(dir, dir, "Hello");
  expect(readVoiceAudio(dir, spoken.audioId)?.audio).toEqual(wave);
  expect(spoken.note.provider).toBe("local-media");
  send.mockResolvedValueOnce(
    Response.json({ model: choice.model, wav: "not-a-clip" }),
  );
  await expect(synthesizeSpeech(dir, dir, "Hello")).rejects.toThrow(
    "VOICE_TTS_INVALID",
  );
});

it("tests only the chosen voice side, rejecting stale choices without changing either slot", async () => {
  const second = { ...choice, model: "fixture-second" };
  const backup = { ...second, side: "backup" } as const;
  for (const slot of ["voice", "voiceOutput"] as const) {
    writeEngineChoice(dir, slot, "primary", choice);
    writeEngineChoice(dir, slot, "backup", second);
  }
  const sample = Buffer.from("test");
  send.mockResolvedValueOnce(Response.json({ model: second.model, text: "SECOND" }));
  expect(await transcribeVoice(dir, sample, "audio/webm", backup)).toBe("SECOND");
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(transcribeVoice(dir, sample, "audio/webm", { ...choice, side: "primary" })).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(2);

  const wave = Buffer.alloc(60);
  wave.write("RIFF");
  wave.write("WAVE", 8);
  send.mockResolvedValueOnce(Response.json({ model: second.model, wav: wave.toString("base64") }));
  const speech = await synthesizeSpeech(dir, dir, "sample", { probe: backup });
  expect(speech.note).toEqual(second);
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(synthesizeSpeech(dir, dir, "sample", {
    probe: { ...choice, side: "primary" },
  })).rejects.toThrow();
  await expect(transcribeVoice(dir, sample, "audio/webm", {
    ...backup, model: "stale",
  })).rejects.toThrow("VOICE_SELECTION_CHANGED");
  await expect(synthesizeSpeech(dir, dir, "sample", {
    probe: { ...backup, provider: "other" },
  })).rejects.toThrow("VOICE_SELECTION_CHANGED");
  expect(send.mock.calls.map(([, opts]) => JSON.parse(opts.body).model))
    .toEqual([second.model, choice.model, second.model, choice.model]);
  for (const slot of ["voice", "voiceOutput"] as const)
    expect(readEnginePair(dir, slot)).toMatchObject({ primary: choice, backup: second });
});

it("keeps Groq and Workers voice tests isolated, including on rejection", async () => {
  writeProviderConnections(dir, {
    groq: {apiKey: "fixture"},
    workersai: {apiKey: "fixture", accountId: "example"},
  });
  const primary = {provider: "groq", side: "primary"} as const;
  const backup = {provider: "workersai", model: "@cf/openai/whisper-large-v3-turbo", side: "backup"} as const;
  writeEngineChoice(dir, "voice", "primary", {provider: primary.provider});
  writeEngineChoice(dir, "voice", "backup", {provider: backup.provider, model: backup.model});
  const sample = Buffer.from("sample");
  send.mockResolvedValueOnce(Response.json({text: "FIRST"}))
    .mockResolvedValueOnce(Response.json({result: {text: "SECOND"}}))
    .mockResolvedValueOnce(new Response(null, {status: 429}));
  expect(await transcribeVoice(dir, sample, "audio/webm", primary)).toBe("FIRST");
  expect(send.mock.calls[0][0]).toContain("api.groq.com/openai/v1/audio/transcriptions");
  expect(send.mock.calls[0][1].body.get("model")).toBe("whisper-large-v3-turbo");
  expect(await transcribeVoice(dir, sample, "audio/webm", backup)).toBe("SECOND");
  expect(send.mock.calls[1][0]).toContain("/accounts/example/ai/run/" + backup.model);
  expect(JSON.parse(send.mock.calls[1][1].body).audio).toBe(sample.toString("base64"));
  await expect(transcribeVoice(dir, sample, "audio/webm", primary)).rejects.toThrow();
  expect(send).toHaveBeenCalledTimes(3);
});

it("tests a draft on its own and keeps the saved primary intact",async()=>{
  writeEngineChoice(dir,"voice","primary",choice);
  const probe = { ...choice, model:"unassigned", draft:true, side:"backup" } as const;
  send.mockResolvedValueOnce(Response.json({model:"unassigned",text:"TEST"}));
  expect(await transcribeVoice(dir,Buffer.from("sample"),"audio/webm",probe)).toBe("TEST");
  expect(readEnginePair(dir,"voice")).toEqual({primary:choice,backup:null});
  expect(send).toHaveBeenCalledTimes(1);
});

it("only invokes the chosen device speech backup after an explicit browser failure",async()=>{
  writeEngineChoice(dir,"voiceOutput","primary",{provider:"browser"});
  await expect(synthesizeSpeech(dir,dir,"example",{browserFailed:true})).rejects.toThrow("VOICE_OUTPUT_NOT_CONNECTED");
  writeEngineChoice(dir,"voiceOutput","backup",choice,true);
  await expect(synthesizeSpeech(dir,dir,"example")).rejects.toThrow("VOICE_OUTPUT_NOT_CONNECTED");
  expect(send).not.toHaveBeenCalled();
  const wave=Buffer.alloc(60);
  wave.write("RIFF"); wave.write("WAVE",8);
  send.mockResolvedValueOnce(Response.json({model:choice.model,wav:wave.toString("base64")}));
  const fallback=await synthesizeSpeech(dir,dir,"example",{browserFailed:true});
  expect(fallback.note.fellBackFrom?.provider).toBe("browser");
  expect(fallback.note.provider).toBe(choice.provider);
  expect(send).toHaveBeenCalledTimes(1);
});

it("treats a wordless stretch of dictation as blank without spending the backup", async () => {
  writeEngineChoice(dir, "voice", "primary", choice);
  writeEngineChoice(dir, "voice", "backup", { ...choice, model: "fixture-second" });
  const sample = Buffer.from("noise");
  const blank = () => Response.json({ model: choice.model, text: " " });
  send.mockResolvedValueOnce(blank()).mockResolvedValueOnce(blank());
  expect(await transcribeVoice(dir, sample, "audio/wav", undefined, undefined, true)).toBe("");
  expect(await transcribeVoice(dir, sample, "audio/wav", undefined, "local", true)).toBe("");
  expect(send).toHaveBeenCalledTimes(2);
  send.mockResolvedValueOnce(blank());
  await expect(
    transcribeVoice(dir, sample, "audio/wav", { ...choice, side: "primary" }),
  ).rejects.toThrow("LOCAL_MEDIA_EMPTY");
});

it("rejects malformed transcription responses even in continuous dictation", async () => {
  writeEngineChoice(dir, "voice", "primary", choice);
  writeEngineChoice(dir, "voice", "backup", { ...choice, model: "fixture-second" });
  const invalid = [
    new Response(null, { status: 204 }),
    new Response(""),
    Response.json({ model: choice.model }),
    Response.json({ model: choice.model, text: null }),
    Response.json({ model: choice.model, text: [] }),
    Response.json({ model: "unexpected", text: "" }),
    Response.json({ model: choice.model, text: "", error: "fixture" }),
  ];
  for (const response of invalid) {
    send.mockResolvedValueOnce(response);
    await expect(
      transcribeVoice(dir, Buffer.from("sound"), "audio/wav", undefined, undefined, true),
    ).rejects.toThrow();
  }
  expect(send).toHaveBeenCalledTimes(invalid.length);
});
