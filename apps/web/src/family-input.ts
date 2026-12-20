import { readHouseholdSource } from "./api";
import {
  householdScenes,
  readHouseholdInput,
  type HouseholdSource,
} from "./household-data";

export async function prepareHouseholdTurn(
  routineId: string,
  content: string,
  photos: string[],
  document: { name: string; documentId?: string | null } | null,
  zh: boolean,
  signal: AbortSignal,
) {
  const language = zh ? "zh" : "en";
  const notice = routineId === householdScenes.notice.id;
  if (!notice && routineId !== householdScenes.warranty.id) {
    if (document || photos.length > 1)
      throw Error(
        zh
          ? "这个工具一次只能收一张照片。请另发文字或一张照片。"
          : "This tool takes text or one photo at a time. Please check the attachments.",
      );
    return null;
  }
  const files = photos.map((assetId, i) => ({
    assetId,
    kind: "image" as const,
    name: (zh ? "照片 " : "Photo ") + (i + 1),
  }));
  if (
    document &&
    (!document.documentId || !document.documentId.endsWith(".pdf"))
  )
    throw Error(
      zh
        ? "这里支持 PDF 和照片。请改用 PDF 或粘贴原文。"
        : "Please attach a PDF or paste the text.",
    );
  const sources = document?.documentId
    ? [
        ...files,
        {
          assetId: document.documentId,
          kind: "document" as const,
          name: document.name,
        },
      ]
    : files;
  if (sources.length > 5)
    throw Error(zh ? "一次最多五份资料。" : "Choose up to five sources.");
  const attachments: HouseholdSource[] = [];
  const notes: string[] = [];
  for (const file of sources) {
    signal.throwIfAborted();
    const result = await readHouseholdSource(
      file.assetId,
      file.kind,
      language,
      signal,
    );
    if (result.engineNote) notes.push(result.engineNote);
    if (!result.text.trim())
      throw Error(zh ? "没读清，请重新拍照。" : "Please take a clearer photo.");
    attachments.push({
      ...file,
      role: notice ? "notice" : "source",
      text: result.text,
      annotations: result.annotations,
    });
  }
  const input = {
    sourceText:
      content.startsWith("(Document:") || content === "(Photo)" ? "" : content,
    language,
    attachments,
    corrections: {},
  };
  if (!readHouseholdInput(input))
    throw Error(zh ? "资料太长，请只选相关内容。" : "Use a shorter extract.");
  return { input, notes };
}
