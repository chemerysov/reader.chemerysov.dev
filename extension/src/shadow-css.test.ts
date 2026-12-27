import { expect, test } from "vitest"

import { forShadow } from "./shadow-css"

test("measures in pixels of Reader's root size", () => {
  expect(forShadow(".a{padding:.25rem 1.5rem;margin:-2rem}")).toBe(
    ".a{padding:4.5px 27px;margin:-36px}"
  )
  expect(forShadow(":host{--spacing:0.25rem}")).toBe(":host{--spacing:4.5px}")
})

test("leaves other units and names alone", () => {
  expect(forShadow(".theorem{width:2em}")).toBe(".theorem{width:2em}")
})

test("leaves the name of a class as it is", () => {
  expect(
    forShadow(String.raw`.h-\[min\(32rem\,50vh\)\]{height:min(32rem,50vh)}`)
  ).toBe(String.raw`.h-\[min\(32rem\,50vh\)\]{height:min(576px,50vh)}`)
})

test("puts the root's rules on the host", () => {
  expect(forShadow(":root,:host{--a:1}")).toBe(":host,:host{--a:1}")
  expect(forShadow(':root[data-theme="dark"]{--a:2}')).toBe(
    ':host([data-theme="dark"]){--a:2}'
  )
})

test("sets what @property starts a property at on everything", () => {
  expect(
    forShadow(
      '@property --tw-x{syntax:"*";inherits:false;initial-value:0}@property --tw-y{syntax:"*";inherits:false}.a{color:red}'
    )
  ).toBe(
    '@layer reader-starts{*,::before,::after,::backdrop{--tw-x:0}}@property --tw-x{syntax:"*";inherits:false;initial-value:0}@property --tw-y{syntax:"*";inherits:false}.a{color:red}'
  )
})

test("gives a length that starts at nothing its unit", () => {
  expect(
    forShadow(
      '@property --w{syntax:"<length>";inherits:false;initial-value:0}@property --n{syntax:"<number>";inherits:false;initial-value:0}'
    )
  ).toMatch(
    /^@layer reader-starts\{\*,::before,::after,::backdrop\{--w:0px;--n:0\}\}/
  )
})

test("starts an inherited property on the host alone", () => {
  expect(
    forShadow(
      '@property --angle{syntax:"<angle>";inherits:true;initial-value:20deg}'
    )
  ).toMatch(/^@layer reader-starts\{:host\{--angle:20deg\}\}/)
})
