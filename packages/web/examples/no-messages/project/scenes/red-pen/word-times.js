// 四句话里，每个词在什么时候变亮。要让哪个词早一点、晚一点亮，改这里；换了新的句子不用来这里，词会自己排开。
// 时间是秒，从片段开头算起。

/** 一行是一句话：words 是每个词和它变亮的时刻，end 是最后一个词说完的时刻 */
const SENTENCES = [
  {
    end: 3.575,
    words: [
      ["I", 0.184],
      ["wrote", 0.445],
      ["to", 0.706],
      ["you,", 0.966],
      ["it", 1.749],
      ["never", 2.01],
      ["left", 2.532],
      ["my", 2.793],
      ["phone", 3.053],
    ],
  },
  {
    end: 3.575,
    words: [
      ["我", 0.184],
      ["发了", 0.445],
      ["一句话，", 0.966],
      ["它", 2.01],
      ["没能", 2.271],
      ["发出去", 2.793],
    ],
  },
  {
    end: 3.849,
    words: [
      ["The", 0.197],
      ["number", 0.719],
      ["on", 1.24],
      ["the", 1.501],
      ["screen", 1.762],
      ["is", 2.023],
      ["still", 2.284],
      ["a", 2.545],
      ["zero", 2.806],
    ],
  },
  {
    end: 3.849,
    words: [
      ["手机上的", 0.197],
      ["数字，", 1.762],
      ["还是", 2.284],
      ["零", 3.327],
    ],
  },
  {
    end: 3.334,
    words: [
      ["No", 0.204],
      ["one", 0.465],
      ["said", 0.726],
      ["a", 0.987],
      ["word,", 1.248],
      ["I", 1.508],
      ["pulled", 1.769],
      ["my", 2.03],
      ["hood", 2.291],
      ["up", 2.813],
    ],
  },
  {
    end: 3.334,
    words: [
      ["没有人", 0.204],
      ["叫我，", 0.987],
      ["我", 1.508],
      ["拉起了", 1.769],
      ["帽子", 2.291],
    ],
  },
  {
    end: 3.052,
    words: [
      ["I", 0.182],
      ["heard", 0.443],
      ["them", 0.704],
      ["laugh,", 0.965],
      ["I", 1.226],
      ["didn't", 1.487],
      ["ask", 2.008],
      ["them", 2.269],
      ["why", 2.53],
    ],
  },
  {
    end: 3.052,
    words: [
      ["全班", 0.182],
      ["都在", 0.704],
      ["笑，", 0.965],
      ["我没敢", 1.226],
      ["问", 2.008],
      ["为什么", 2.269],
    ],
  },
];

/** 整句是新写的：第一个词在片段开始以后多久亮，最后一个词说完时离片段结束还有多久 */
const AFTER = 0.2,
  BEFORE = 0.25;

/** 改过的句子和原来的有这么像，才算是那一句：1 是一样，0 是一个词也不同 */
const ALIKE = 0.4;

/** 一句话分成词：汉字一个一个分，标点跟着前面的字；别的按空格分 */
const split = (line) => line.match(/\p{Script=Han}\p{P}*|[^\p{Script=Han}\s]+/gu) ?? [];

/** 两句话有多像：一样的词占几成，不管标点 */
function likeness(one, other) {
  const [a, b] = [one, other].map((line) =>
    split(line).map((word) => word.replace(/\p{P}/gu, "").toLowerCase()),
  );
  const left = [...b];
  const same = a.filter((word) => {
    const at = left.indexOf(word);
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
  return (2 * same.length) / Math.max(1, a.length + b.length);
}

/** line 的每个词和它变亮的时刻。length 是片段多长 */
function timesOf(line, length) {
  const known = SENTENCES.map(({ words, end }) => {
    const whole = words.map(([word]) => word).join(" ");
    return { words, end, whole, like: likeness(line, whole) };
  });
  const nearest = known.reduce((best, each) => (each.like > best.like ? each : best));
  const plain = (text) => text.replace(/\s/g, "");
  if (plain(line) === plain(nearest.whole)) return nearest.words;
  const [from, to] =
    nearest.like >= ALIKE
      ? [nearest.words[0][1], nearest.end]
      : [AFTER, Math.max(length - BEFORE, AFTER)];
  const words = split(line);
  return words.map((word, i) => [word, from + ((to - from) * i) / words.length]);
}

/** 到 seconds 这一刻，line 从头数起有几个字已经亮了 */
export function litUpTo(line, seconds, length) {
  let lit = 0;
  for (const [word, time] of timesOf(line, length)) {
    // 词的时刻只记到毫秒，让正好落在整帧上的不晚一帧
    if (time > seconds + 1e-6) break;
    lit = line.indexOf(word, lit) + word.length;
  }
  return lit;
}
