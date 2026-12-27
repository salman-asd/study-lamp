import { parseSpreadsheet } from "./documentViewerUtils";

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({ ok: true, sheets: parseSpreadsheet(event.data) });
  } catch (error) {
    self.postMessage({ ok: false, message: error instanceof Error ? error.message : "Couldn't read this Excel workbook." });
  }
};
