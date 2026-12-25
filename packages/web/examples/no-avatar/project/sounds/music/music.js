// 谱子在 code/song.js，乐器和混音在 code/band.js。
import { perform } from "../../code/band.js";
import { SONG } from "../../code/song.js";

aq.sound(({ frames, sampleRate, seed, params }) => {
  const { melody = 1, chords = 1, bass = 1, drums = 1 } = params;
  return perform(SONG, { frames, sampleRate, seed, levels: { melody, chords, bass, drums } });
});
