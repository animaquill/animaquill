/*
 * Sound at another speed with its pitch kept: WSOLA, short grains of the sound laid over each other
 * at the new speed, each taken from near where it belongs, where it goes on best from the one
 * before. After "WSOLA" by Verhelst and Hemon, and what Chromium does for videos (media/filters/
 * wsola_internals.cc, BSD-3-Clause, see LICENSES/chromium-wsola.txt), from where the sizes come.
 *
 * What differs is how the places get picked. Playing on is always perfect, only a jump can be heard,
 * and here all of the sound is there beforehand. So this looks for the way through a whole stretch
 * whose jumps are the least audible together (a beam search), and not for the best next grain: it
 * jumps by whole periods of a voice, in pauses and in quiet places, and not across an attack, which
 * would be heard twice or not at all. An attack itself is held to its place in time.
 *
 * The outcome is where each grain comes from, whole numbers. Samples then follow from these numbers
 * and the sound alone (`renderHop`), wherever one starts.
 *
 * Everything here is at the rate of the mix. A "hop" is a grain by its number: grain `i` is in full
 * at output sample `i * HOP`, where it plays the sample of the media that its place says, and it
 * fades out to where the next one is.
 */

/** Samples from one grain to the next: 10 ms. A grain is twice as long. */
export const HOP = 480;
/** How far from where it belongs a grain may come from: 15 ms of the media, see `driftAt`. */
const DRIFT = 720;
/** Up to this many times as fast, two grains still have all of the sound between them. */
const WHOLE_RATE = 2;
/** Faster than this, more is left out than kept, whatever one does. */
const MOST_RATE = 16;

/** Changes whenever the same sound could give other places: tables of another one do not count. */
export const WSOLA_VERSION = 2;

/** A stretch of a sound in one channel, by which the places get picked. */
export interface MonoSamples {
  /** Which sample of the media `data[0]` is. */
  readonly first: number;
  readonly data: Float32Array;
}

/** The way through a stretch: `places[n]` is the media sample that grain `first + n` plays. */
export interface GrainPath {
  readonly first: number;
  readonly places: Int32Array;
}

/* ---- What a jump and a place cost. One is a jump between loud stretches with nothing in common. */

/** For a jump of any kind, so that where nothing fits (noise), there are as few as can be. */
const JUMP = 0.05;
/** For being as far off as a grain may, each time: a way back to the middle leaves room. */
const OFF = 0.001;
/** For an attack that a jump repeats or leaves out: the worst that can happen. */
const ACROSS = 3;
/**
 * For one that a grain leaves behind it for good, where grains are too far apart for the next one to
 * play it in time. That one pays `ACROSS` for it, but by then the ways that had it are given up.
 */
const LEFT = 1;
/** For one that fades out right after it began, or that fades in. */
const FADED = 0.7;
/** For an attack that is off by `HELD`, in output samples: less is hardly anything, more is a lot. */
const LATE = 1;
const HELD = 160;
/** A frame is some of an attack from this many dB over those before it on, and all of one at `ALL`. */
const SOME = 9;
const ALL = 18;

/**
 * The search keeps the cheapest way to each of these parts of where a grain may be, 5 ms each: an
 * attack that is about to come can then be met from anywhere, also from what costs a little more now.
 */
const PARTS = 6;
/** What a way may cost more than the cheapest: it could still save an attack from going wrong. */
const WORSE = 2;

/**
 * How far from where it belongs a grain may come from where the media goes `rate` times as fast as
 * the grains do. Up to twice as fast that is `DRIFT`. Faster, grains leave out some of the sound
 * between them, and this grows with that, so that one can still get to any attack in there and play
 * it in time: that takes `(rate - 1) * HOP / 2`.
 */
export function driftAt(rate: number): number {
  const more = (Math.min(rate, MOST_RATE) - WHOLE_RATE) * (HOP / 2);
  // As many steps of the low rate for each part. The rate comes from places: it is not quite exact.
  const step = (PARTS * LOW) / 2;
  return DRIFT + step * Math.max(Math.ceil(more / step - 1e-6), 0);
}

/* ---- The sound in three rates: most of the search is at a low one, where it is quick. */

const LOW = 12;
const MIDDLE = 6;
/** What two stretches of sound are compared over: 20 ms, more than one period of a low voice. */
const LOW_WINDOW = 80;
const MIDDLE_WINDOW = 160;
const FULL_WINDOW = 960;
/** Attacks are found in steps of 2.5 ms. */
const FRAME = 120;
/** An attack stands out against this many frames before it, more than a period of a low voice. */
const BEFORE = 6;

interface Analysis {
  readonly mono: MonoSamples;
  readonly middle: Float32Array;
  readonly middleFirst: number;
  readonly low: Float32Array;
  readonly lowFirst: number;
  /** The energy of the low one up to each sample. */
  readonly energy: Float64Array;
  /** The energy of a loud window. */
  readonly loud: number;
  /** How much of an attack there was up to each frame: a clap adds 1. */
  readonly attacks: Float64Array;
  readonly attackFirst: number;
}

/** A low-pass filter with this many taps on each side, up to `cutoff` of the rate. */
function lowPass(side: number, cutoff: number): Float64Array {
  const taps = new Float64Array(2 * side + 1);
  let sum = 0;
  for (let index = -side; index <= side; index += 1) {
    const angle = 2 * Math.PI * cutoff * index;
    const sinc = index === 0 ? 1 : Math.sin(angle) / angle;
    const tap = sinc * (0.5 + 0.5 * Math.cos((Math.PI * index) / (side + 1)));
    taps[index + side] = tap;
    sum += tap;
  }
  return taps.map((tap) => tap / sum);
}

const TO_MIDDLE = lowPass(36, 3400 / 48_000);
const TO_LOW = lowPass(12, 1700 / 8000);

/** Every `step`th sample, filtered. Sample `n` of the outcome is where `n * step` is. */
function decimate(
  input: Float32Array,
  inputFirst: number,
  taps: Float64Array,
  step: number,
): { data: Float32Array; first: number } {
  const side = (taps.length - 1) / 2;
  const first = Math.ceil(inputFirst / step);
  const count = Math.max(Math.ceil((inputFirst + input.length) / step) - first, 0);
  const data = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const middle = (first + index) * step - inputFirst;
    const from = Math.max(middle - side, 0);
    const to = Math.min(middle + side, input.length - 1);
    let sum = 0;
    for (let at = from; at <= to; at += 1) {
      sum += (input[at] as number) * (taps[at - middle + side] as number);
    }
    data[index] = sum;
  }
  return { data, first };
}

/** Takes away what is slower than a voice: rumble and an offset would make all alike. */
function withoutRumble(data: Float32Array): void {
  const side = 80;
  const sums = new Float64Array(data.length + 1);
  for (let index = 0; index < data.length; index += 1) {
    sums[index + 1] = (sums[index] as number) + (data[index] as number);
  }
  for (let index = 0; index < data.length; index += 1) {
    const from = Math.max(index - side, 0);
    const to = Math.min(index + side + 1, data.length);
    data[index] =
      (data[index] as number) - ((sums[to] as number) - (sums[from] as number)) / (to - from);
  }
}

/** Where sounds begin, from how much louder each frame is than those right before it. */
function attacksOf({ data, first }: MonoSamples): { sums: Float64Array; first: number } {
  const start = Math.ceil(first / FRAME);
  const count = Math.max(Math.floor((first + data.length) / FRAME) - start, 0);
  const whole = new Float64Array(count);
  // Steps from one sample to the next, which is mostly what is high: a cymbal over a bass.
  const high = new Float64Array(count);
  let most = 0;
  let mostHigh = 0;
  for (let frame = 0; frame < count; frame += 1) {
    const from = (start + frame) * FRAME - first;
    let last = data[Math.max(from - 1, 0)] as number;
    let energy = 0;
    let steps = 0;
    for (let index = from; index < from + FRAME; index += 1) {
      const sample = data[index] as number;
      energy += sample * sample;
      steps += (sample - last) * (sample - last);
      last = sample;
    }
    whole[frame] = energy;
    high[frame] = steps;
    most = Math.max(most, energy);
    mostHigh = Math.max(mostHigh, steps);
  }
  const rise = (energies: Float64Array, frame: number, floor: number) => {
    let before = 0;
    for (let index = Math.max(frame - BEFORE, 0); index < frame; index += 1) {
      before = Math.max(before, energies[index] as number);
    }
    return ((energies[frame] as number) + floor) / (before + floor);
  };
  const sums = new Float64Array(count + 1);
  for (let frame = 0; frame < count; frame += 1) {
    // What is 35 dB below the loudest frame does not count as an attack, and not as quiet either.
    const louder = Math.max(
      rise(whole, frame, most * 3e-4 + 1e-12),
      rise(high, frame, mostHigh * 3e-4 + 1e-12),
    );
    const attack = Math.min(Math.max((10 * Math.log10(louder) - SOME) / (ALL - SOME), 0), 1);
    sums[frame + 1] = (sums[frame] as number) + attack;
  }
  return { sums, first: start };
}

function analyse(mono: MonoSamples): Analysis {
  const middle = decimate(mono.data, mono.first, TO_MIDDLE, MIDDLE);
  withoutRumble(middle.data);
  const low = decimate(middle.data, middle.first, TO_LOW, LOW / MIDDLE);
  const energy = new Float64Array(low.data.length + 1);
  for (let index = 0; index < low.data.length; index += 1) {
    const sample = low.data[index] as number;
    energy[index + 1] = (energy[index] as number) + sample * sample;
  }
  const windows: number[] = [];
  for (let index = 0; index + LOW_WINDOW < energy.length; index += LOW_WINDOW) {
    windows.push((energy[index + LOW_WINDOW] as number) - (energy[index] as number));
  }
  const sorted = windows.toSorted((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  const attacks = attacksOf(mono);
  return {
    mono,
    middle: middle.data,
    middleFirst: middle.first,
    low: low.data,
    lowFirst: low.first,
    energy,
    loud,
    attacks: attacks.sums,
    attackFirst: attacks.first,
  };
}

/** Attacks from media sample `from` up to `to`. */
function attacksIn({ attacks, attackFirst }: Analysis, from: number, to: number): number {
  const last = attacks.length - 1;
  const low = Math.min(Math.max(Math.floor(from / FRAME) - attackFirst, 0), last);
  const high = Math.min(Math.max(Math.ceil(to / FRAME) - attackFirst, 0), last);
  return (attacks[high] as number) - (attacks[low] as number);
}

/**
 * What it costs that the attacks which a grain plays come too early or too late. The grain has them
 * for the 10 ms around its middle, and goes on in the media at its own speed there, not at `rate`:
 * so each one is off by a little more or less than the grain itself.
 */
function lateness(analysis: Analysis, place: number, target: number, rate: number): number {
  const { attacks, attackFirst } = analysis;
  const from = place - HOP / 2;
  if (attacksIn(analysis, from, place + HOP / 2) === 0) return 0;
  let cost = 0;
  for (let frame = Math.floor(from / FRAME); frame * FRAME < place + HOP / 2; frame += 1) {
    const index = frame - attackFirst;
    if (index < 0 || index + 1 >= attacks.length) continue;
    const attack = (attacks[index + 1] as number) - (attacks[index] as number);
    if (attack === 0) continue;
    const beside = (frame + 0.5) * FRAME - place;
    const late = (place - target + beside * (1 - rate)) / rate / HELD;
    cost += LATE * attack * Math.min(late ** 4, 20);
  }
  return cost;
}

/**
 * How alike the windows of `data` that start at `a` and `b` are, from −1 to 1, by every `stride`th
 * sample. 0 where one is silent.
 */
function likeness(data: Float32Array, a: number, b: number, count: number, stride = 1): number {
  if (a < 0 || b < 0 || a + count > data.length || b + count > data.length) return 0;
  let dot = 0;
  let energyA = 0;
  let energyB = 0;
  for (let index = 0; index < count; index += stride) {
    const x = data[a + index] as number;
    const y = data[b + index] as number;
    dot += x * y;
    energyA += x * x;
    energyB += y * y;
  }
  const both = energyA * energyB;
  return both > 1e-20 ? dot / Math.sqrt(both) : 0;
}

/** How much one hears of what goes on in two windows with this energy, next to a loud one. */
const audible = (energy: number, loud: number): number =>
  loud > 1e-9 ? Math.min(Math.sqrt(Math.sqrt(energy / loud)), 1) : 0;

/** What it costs that a jump from media sample `a` to `b` has attacks on its way, or next to it. */
const across = (analysis: Analysis, a: number, b: number): number =>
  ACROSS * attacksIn(analysis, Math.min(a, b), Math.max(a, b)) +
  FADED * (attacksIn(analysis, a - HOP, a) + attacksIn(analysis, b - HOP / 2, b));

/** Finds, for a jump that leaves at `a` and lands near `b`, where near it fits best. */
function refine(analysis: Analysis, a: number, b: number): number {
  const { middle, middleFirst, mono } = analysis;
  const from = Math.round(a / MIDDLE) - middleFirst - MIDDLE_WINDOW / 2;
  const near = Math.round((b - a) / MIDDLE);
  const likes = CLOSE.map((step) => likeness(middle, from, from + near + step, MIDDLE_WINDOW));
  // The one in the middle where all are the same, as in silence.
  let best = 2;
  likes.forEach((like, index) => {
    if (like > (likes[best] as number) + 1e-9) best = index;
  });
  // The top of a curve through it and those beside it: between two samples of this rate.
  const [left, top, right] = [likes[best - 1], likes[best] as number, likes[best + 1]];
  let lag = near + (CLOSE[best] as number);
  if (left !== undefined && right !== undefined) {
    const bend = left - 2 * top + right;
    if (bend < -1e-9) lag += (left - right) / (2 * bend);
  }
  const middled = Math.round(lag * MIDDLE);
  const leaves = a - mono.first - FULL_WINDOW / 2;
  let place = middled;
  let most = likeness(mono.data, leaves, leaves + middled, FULL_WINDOW, 3);
  for (const step of [-1, 1]) {
    const like = likeness(mono.data, leaves, leaves + middled + step, FULL_WINDOW, 3);
    if (like > most + 1e-9) {
      most = like;
      place = middled + step;
    }
  }
  return a + place;
}

/** Steps of the middle rate around where the low one says. */
const CLOSE = [-2, -1, 0, 1, 2];

/** The energy of a window at the low rate, 0 where there is no sound. */
const energyAt = ({ energy }: Analysis, from: number): number =>
  from < 0 || from + LOW_WINDOW >= energy.length
    ? 0
    : (energy[from + LOW_WINDOW] as number) - (energy[from] as number);

/** What it costs to go from one window at the low rate to another, by how alike they are. */
function unlike(analysis: Analysis, from: number, energyA: number, to: number): number {
  const energyB = energyAt(analysis, to);
  const heard = audible((energyA + energyB) / 2, analysis.loud);
  // Nothing to hear on either side: anywhere is fine.
  if (heard < 0.03) return 0;
  const both = energyA * energyB;
  if (both <= 1e-20) return heard;
  const { low } = analysis;
  let dot = 0;
  for (let index = 0; index < LOW_WINDOW; index += 4) {
    dot +=
      (low[from + index] as number) * (low[to + index] as number) +
      (low[from + index + 1] as number) * (low[to + index + 1] as number) +
      (low[from + index + 2] as number) * (low[to + index + 2] as number) +
      (low[from + index + 3] as number) * (low[to + index + 3] as number);
  }
  // One bad jump is worse than several that are nearly right.
  const miss = Math.max(1 - dot / Math.sqrt(both), 0);
  return heard * miss * Math.sqrt(miss);
}

/** Where a window around a media sample starts at the low rate. */
const windowAt = ({ lowFirst }: Analysis, middle: number): number =>
  Math.round(middle / LOW) - lowFirst - LOW_WINDOW / 2;

/** Where the media is at each hop, in samples, going by the speed alone. */
export type Nominal = (hop: number) => number;

/** Grains that get planned in one go, some milliseconds of work, see `planning`. */
const AT_ONCE = 100;

/**
 * The best way from grain `first` through `count` of them. It starts right where it belongs, so it
 * comes from what is in this stretch alone. `mono` has to reach twice as far as a grain may be off,
 * and a grain more, beyond the places at both ends (what is not there is silence). Yields now and
 * then, for whoever has to do something else in between.
 */
export function* planning(
  mono: MonoSamples,
  nominal: Nominal,
  first: number,
  count: number,
): Generator<void, GrainPath> {
  const analysis = analyse(mono);
  const places = new Int32Array(count);
  if (count === 0) return { first, places };
  // The way to each part at each hop, and which part of the hop before it comes from.
  const placeAt = new Int32Array(count * PARTS);
  const parentAt = new Uint8Array(count * PARTS);
  let target = nominal(first);
  const start = PARTS / 2;
  placeAt[start] = Math.round(target);
  let costs = new Float64Array(PARTS).fill(Number.POSITIVE_INFINITY);
  costs[start] = 0;

  const mostLags = (2 * driftAt(MOST_RATE)) / LOW + 1;
  const offs = new Float64Array(mostLags);
  const partOfLag = new Uint8Array(mostLags);
  let lags = 0;
  let next = new Float64Array(PARTS);
  const jumped = new Uint8Array(PARTS);
  const order = Array.from({ length: PARTS }, (_, part) => part);

  for (let hop = 1; hop < count; hop += 1) {
    if (hop % AT_ONCE === 0) yield;
    const before = target;
    target = nominal(first + hop);
    const rate = Math.max((target - before) / HOP, 0.01);
    const drift = driftAt(rate);
    // A step of the low rate each, over all of where a grain may be.
    if (lags !== (2 * drift) / LOW + 1) {
      lags = (2 * drift) / LOW + 1;
      const lagsInPart = (lags - 1) / PARTS;
      for (let lag = 0; lag < lags; lag += 1) {
        partOfLag[lag] = Math.min(Math.floor(lag / lagsInPart), PARTS - 1);
      }
    }
    const offAt = (place: number) => {
      const share = (place - target) / drift;
      const cost = OFF * share * share + lateness(analysis, place, target, rate);
      if (rate <= WHOLE_RATE + 1e-6) return cost;
      const over = target + (rate * HOP) / 2;
      const ends = place + HOP / 2;
      return ends < over ? cost + LEFT * attacksIn(analysis, ends, over) : cost;
    };
    next.fill(Number.POSITIVE_INFINITY);
    const base = hop * PARTS;
    const lowest = Math.round((target - drift) / LOW) * LOW;
    const lands = lowest - HOP / 2;
    for (let lag = 0; lag < lags; lag += 1) offs[lag] = offAt(lowest + lag * LOW);

    // Playing on, from wherever that is possible.
    for (let from = 0; from < PARTS; from += 1) {
      const on = (placeAt[base - PARTS + from] as number) + HOP;
      if ((costs[from] as number) > WORSE || Math.abs(on - target) > drift) continue;
      const lag = Math.min(Math.max(Math.floor((on - lowest) / LOW), 0), lags - 1);
      const part = partOfLag[lag] as number;
      const cost = (costs[from] as number) + offAt(on);
      if (cost >= (next[part] as number)) continue;
      next[part] = cost;
      placeAt[base + part] = on;
      parentAt[base + part] = from;
      jumped[part] = 0;
    }

    // Jumping, from the cheapest way first: most of what the others offer costs more from the start.
    order.sort((a, b) => (costs[a] as number) - (costs[b] as number) || a - b);
    for (const from of order) {
      const cost = costs[from] as number;
      if (cost > WORSE) break;
      const place = placeAt[base - PARTS + from] as number;
      // Right next to where it goes on anyway is no jump.
      const on = Math.abs(place + HOP - target) <= drift ? (place + HOP - lowest) / LOW : -9;
      const leaves = place + HOP / 2;
      const window = windowAt(analysis, leaves);
      const energy = energyAt(analysis, window);
      const to = windowAt(analysis, lands);
      const last = Math.max(leaves, lands + 2 * drift);
      const crosses = attacksIn(analysis, Math.min(leaves, lands) - HOP, last) > 0;
      for (let lag = 0; lag < lags; lag += 1) {
        const part = partOfLag[lag] as number;
        const most = next[part] as number;
        let whole = cost + JUMP + (offs[lag] as number);
        if (whole >= most || Math.abs(lag - on) < 2) continue;
        whole += unlike(analysis, window, energy, to + lag);
        if (whole >= most) continue;
        if (crosses) whole += across(analysis, leaves, lands + lag * LOW);
        if (whole >= most) continue;
        next[part] = whole;
        placeAt[base + part] = lowest + lag * LOW;
        parentAt[base + part] = from;
        jumped[part] = 1;
      }
    }

    let least = Number.POSITIVE_INFINITY;
    for (const cost of next) least = Math.min(least, cost);
    for (let part = 0; part < PARTS; part += 1) {
      next[part] = (next[part] as number) - least;
      if (!jumped[part] || (next[part] as number) > WORSE) continue;
      const from = parentAt[base + part] as number;
      const leaves = (placeAt[base - PARTS + from] as number) + HOP / 2;
      const to = (placeAt[base + part] as number) - HOP / 2;
      placeAt[base + part] = refine(analysis, leaves, to) + HOP / 2;
    }
    [costs, next] = [next, costs];
  }

  let way = costs.indexOf(Math.min(...costs));
  for (let hop = count - 1; hop >= 0; hop -= 1) {
    places[hop] = placeAt[hop * PARTS + way] as number;
    way = parentAt[hop * PARTS + way] as number;
  }
  return { first, places };
}

/** Where one path hands over to the next, see `findSeam`. */
export interface Seam {
  /** The last grain of the one before. */
  readonly hop: number;
  /** How far off its own places the next one starts, in samples. It gets there `GLIDE` hops later. */
  readonly shift: number;
}

/** How far a path may start off its places at a seam, and over how many grains it gets there. */
const SHIFT = 240;
export const GLIDE = 150;

/**
 * Where to go from one path to the next that starts while the first still goes on: the place where
 * the two fit best. In speech that mostly is a pause. A tone that goes on and on is in another phase
 * on the two paths, all along: then the next one starts a little beside its places, where the phase
 * is right, and gets to them within a second and a half, which bends the pitch by a few cents. Where
 * there are attacks after it, it keeps closer to its places, for these to be in time.
 */
export function findSeam(mono: MonoSamples, before: GrainPath, after: GrainPath): Seam {
  const analysis = analyse(mono);
  const lags = SHIFT / LOW;
  const last = Math.min(before.first + before.places.length, after.first + after.places.length) - 2;
  const hops = after.places.length - 1;
  const went = (after.places[hops] as number) - (after.places[0] as number);
  const rate = Math.max(went / (hops * HOP), 0.01);
  const end = mono.first + mono.data.length;
  let best = { cost: Number.POSITIVE_INFINITY, hop: after.first, lag: 0 };
  for (let hop = after.first; hop <= last; hop += 1) {
    const place = before.places[hop - before.first] as number;
    const next = after.places[hop + 1 - after.first] as number;
    if (next === place + HOP) return { hop, shift: 0 };
    const leaves = place + HOP / 2;
    const lands = next - HOP / 2;
    const from = windowAt(analysis, leaves);
    const to = windowAt(analysis, lands);
    const energy = energyAt(analysis, from);
    const attack = across(analysis, leaves, lands);
    const coming = Math.min(attacksIn(analysis, lands, end), 3);
    for (let lag = -lags; lag <= lags; lag += 1) {
      const late = (lag * LOW) / rate / HELD;
      const beside = (0.15 * Math.abs(lag)) / lags + LATE * coming * late ** 4;
      if (attack + beside >= best.cost) continue;
      const cost = attack + beside + unlike(analysis, from, energy, to + lag);
      if (cost < best.cost) best = { cost, hop, lag };
    }
  }
  const { hop, lag } = best;
  const place = before.places[hop - before.first] as number;
  const next = after.places[hop + 1 - after.first] as number;
  const lands = next - HOP / 2 + lag * LOW;
  return { hop, shift: refine(analysis, place + HOP / 2, lands) + HOP / 2 - next };
}

/** How far off its place a path is `hops` grains after a seam, whose glide takes `glide` of them. */
export const shiftAfter = (shift: number, hops: number, glide: number): number =>
  hops >= glide ? 0 : Math.round((shift * (glide - hops)) / glide);

/* ---- From places to samples. */

/** One stretch of a sound at the rate of the mix, one channel or two. */
export interface MediaSamples {
  /** Which sample of the media the first one is. */
  readonly first: number;
  readonly channels: readonly Float32Array[];
}

const FADE = Float64Array.from({ length: HOP }, (_, index) => {
  return 0.5 + 0.5 * Math.cos((Math.PI * index) / HOP);
});

/**
 * The samples from one grain, at place `from`, to the next, at `to`, into `out` from `at` on. Where
 * the second goes on from the first these are the samples of the media, bit for bit. Two grains that
 * have nothing in common, as in noise, are quieter while they mix than each alone, and with a jump
 * every few hundredths of a second it would flutter: so the fade is made up for by how alike they
 * are. `media` has to have the samples of both.
 */
export function renderHop(
  media: MediaSamples,
  from: number,
  to: number,
  out: readonly (Float32Array | Float64Array)[],
  at: number,
): void {
  const { channels, first } = media;
  const a = from - first;
  const b = to - HOP - first;
  if (a === b) {
    channels.forEach((channel, index) => out[index]?.set(channel.subarray(a, a + HOP), at));
    return;
  }
  let dot = 0;
  let energyA = 0;
  let energyB = 0;
  for (const channel of channels) {
    for (let index = 0; index < HOP; index += 1) {
      const x = channel[a + index] as number;
      const y = channel[b + index] as number;
      dot += x * y;
      energyA += x * x;
      energyB += y * y;
    }
  }
  const both = energyA * energyB;
  const like = both > 1e-20 ? Math.min(Math.max(dot / Math.sqrt(both), 0), 1) : 1;
  channels.forEach((channel, which) => {
    const target = out[which];
    if (!target) return;
    for (let index = 0; index < HOP; index += 1) {
      const down = FADE[index] as number;
      const up = 1 - down;
      const gain = 1 / Math.sqrt(1 - 2 * (1 - like) * down * up);
      target[at + index] =
        gain * (down * (channel[a + index] as number) + up * (channel[b + index] as number));
    }
  });
}
