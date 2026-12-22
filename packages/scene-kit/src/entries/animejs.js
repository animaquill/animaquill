import * as all from "animejs";

export * from "animejs";

/**
 * `import anime from "animejs"` is how many write it, and version 5 has no default export. This one
 * has everything on it; called as in version 3, it says how that is written now.
 */
const anime = () => {
  throw new Error(
    "anime({ targets, … }) is anime.js 3, and this is 5: anime.animate(targets, { … }), " +
      "anime.createTimeline(), anime.stagger(…)",
  );
};
export default Object.assign(anime, all);
