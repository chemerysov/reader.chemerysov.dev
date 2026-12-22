// The module tools/espeak/build.sh builds from eSpeak NG and reader.c.

export type EspeakModule = {
  FS: {
    mkdir(path: string): void
    writeFile(path: string, data: Uint8Array | string): void
  }
  ccall(
    name: "reader_start" | "reader_language",
    returns: "number",
    types: ["string"],
    values: [string]
  ): number
  ccall(
    name: "reader_phonemes",
    returns: "number",
    types: ["string", "number"],
    values: [string, number]
  ): number
  UTF8ToString(pointer: number): string
  _free(pointer: number): void
}

export default function createModule(): Promise<EspeakModule>
