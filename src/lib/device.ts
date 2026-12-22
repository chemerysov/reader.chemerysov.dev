/** A phone or tablet: a touch screen, and no mouse or trackpad. */
export const handheld =
  navigator.maxTouchPoints > 0 && !matchMedia("(any-pointer: fine)").matches
