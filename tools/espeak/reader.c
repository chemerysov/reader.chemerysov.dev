// The three calls Reader makes to eSpeak NG: start it on a data folder, pick
// a language, and turn text into phonemes.
#include <stdlib.h>
#include <string.h>

#include <emscripten/emscripten.h>
#include <espeak-ng/speak_lib.h>

EMSCRIPTEN_KEEPALIVE int reader_start(const char *data) {
  return espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, data,
                           espeakINITIALIZE_DONT_EXIT);
}

EMSCRIPTEN_KEEPALIVE int reader_language(const char *name) {
  return espeak_SetVoiceByName(name);
}

// The phonemes of the whole text, its clauses separated by line breaks. The
// caller frees the result.
EMSCRIPTEN_KEEPALIVE char *reader_phonemes(const char *text, int mode) {
  size_t size = 256;
  size_t length = 0;
  char *out = malloc(size);
  const void *rest = text;
  out[0] = 0;
  while (rest != NULL) {
    const char *clause = espeak_TextToPhonemes(&rest, espeakCHARS_UTF8, mode);
    if (clause == NULL) {
      break;
    }
    size_t add = strlen(clause);
    if (length + add + 2 > size) {
      size = (length + add + 2) * 2;
      out = realloc(out, size);
    }
    memcpy(out + length, clause, add);
    length += add;
    out[length++] = '\n';
    out[length] = 0;
  }
  return out;
}
