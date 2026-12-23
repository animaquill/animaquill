import { $, colors, say, rise, go, out } from "../../code/poster.js";

aq.frame((t) => {
  colors(t);
  rise(say("word", aq.param("word", t)), t, -0.3);
  $("slab").style.transform = `scaleX(${out(go(t, 0.25, 0.4))})`;
  rise(say("one", aq.param("one", t)), t, 0.5);
  rise(say("two", aq.param("two", t)), t, 0.75);
  rise(say("three", aq.param("three", t)), t, 1);
});
