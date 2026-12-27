import { existsSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { checkClip, withClipFiles, clipFingerprint } from "../src/modules/core/chat-clip.js";

describe("temporary chat media", () => {
  const sample = {seconds:1, pcm:Buffer.alloc(48000).toString("base64"),frames:[Buffer.alloc(230400).toString("base64")]};
  it("rejects incomplete or malformed inputs before creating files", () => {
    for (const clip of [{frames:[]}, {pcm:"!!!!",frames:[]}, {frames:["not pixels"]}, {pcm:"AA==",frames:[]}])
      expect(()=>checkClip({...clip,seconds:1})).toThrow(/Invalid clip/);
    expect(clipFingerprint(sample)).not.toEqual(clipFingerprint({...sample,frames:[]}));
  });
  it("sends normalized WAV and timestamped PNG, removes both on failure", async()=>{
    const paths:string[]=[];
    await expect(withClipFiles(sample,async items=>{
      for(const item of items) if ("path" in item) paths.push(String(item.path));
      expect(items[1]).toEqual({type:"text",text:"0.50 s"});
      expect(readFileSync(paths[0]!).subarray(0,4).toString()).toBe("RIFF");
      expect(readFileSync(paths[1]!).subarray(1,4).toString()).toBe("PNG");
      throw new Error("stopped");
    })).rejects.toThrow("stopped");
    expect(paths.map(path=>existsSync(path))).toEqual([false,false]);
  });
});
