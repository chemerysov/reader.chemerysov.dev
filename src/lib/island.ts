// Where the glass that holds the controls of a reading lies on a phone
// (`Island.swift` on iOS): along the foot of the text, or as a pill at a side
// of it, and anywhere between the two on its way.

import type { Spring } from "./motion"

export type Size = { width: number; height: number }
export type Point = { x: number; y: number }
export type Frame = Point & Size
/** How far across and down its room the pill is, from 0 to 1. */
export type Place = Point

/** Between the pill and the edges of its room, in pixels. */
export const GAP = 8
/** The least height of a room in which the pill is a column, in rem. */
export const COLUMN = 19
/** How far a finger moves before it drags the pill, in pixels. */
export const SLACK = 6
/** How long a press may still be meant for what was there, in milliseconds. */
export const ARRIVES = 500
/** How far a throw goes: so many seconds on at the speed it was let go at. */
export const THROWN = 0.25

/** From one of its two places to the other, and to the side it is let go at. */
export const FLIGHT: Spring = { duration: 0.42, bounce: 0.2 }
// The second swings so little that a hard throw does not leave the screen.
export const SETTLE: Spring = { duration: 0.45, bounce: 0.15 }
/** How long either takes where motion is not wanted, in seconds. */
export const STILL = 0.2

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** How far a value has come from one bound to the other, from 0 to 1. */
export const share = (value: number, from: number, to: number) =>
  clamp((value - from) / (to - from))

/**
 * How small what is on the glass is drawn to lie within it, while the glass
 * is not yet as large as it.
 */
export const fit = (size: Size, frame: Size) =>
  size.width > 0 && size.height > 0
    ? Math.min(1, frame.width / size.width, frame.height / size.height)
    : 1

/** At the side nearer to it, for the hand that holds the phone. */
export const atSide = (place: Place): Place => ({
  x: place.x < 0.5 ? 0 : 1,
  y: clamp(place.y),
})

/** How far the pill can move in its room. */
export const reach = (room: Size, pill: Size): Size => ({
  width: Math.max(1, room.width - pill.width - 2 * GAP),
  height: Math.max(1, room.height - pill.height - 2 * GAP),
})

/** Where the pill is once moved so many pixels from a place. */
export function movedBy(
  place: Place,
  moved: Point,
  { width, height }: Size
): Place {
  return {
    x: clamp(place.x + moved.x / width),
    y: clamp(place.y + moved.y / height),
  }
}

export function floatingFrame(room: Frame, pill: Size, place: Place): Frame {
  const { width, height } = reach(room, pill)
  return {
    x: room.x + GAP + place.x * width,
    y: room.y + GAP + place.y * height,
    width: pill.width,
    height: pill.height,
  }
}

/** The frame so far of the way from one to another. */
export const between = (from: Frame, to: Frame, by: number): Frame => ({
  x: from.x + (to.x - from.x) * by,
  y: from.y + (to.y - from.y) * by,
  width: from.width + (to.width - from.width) * by,
  height: from.height + (to.height - from.height) * by,
})
