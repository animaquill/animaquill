// 同一时刻，换了号的那个人的手机上开着她的合照。他看了一会儿，两根手指把照片放大，停在她的笑脸上。
import { closeOnHisPhone } from "../../code/his-phone.js";
import { actor, person, stage } from "../../code/stage.js";
import { EV } from "../../code/timing.js";

const phone = actor("phone", "他的手机");
const fingers = actor("fingers", "两根手指");
const her = person("photoHer", "她和男朋友合照里的她", { who: "girl" });
const him = person("photoHim", "她和男朋友合照里的他");

stage(EV.arrive, (ctx, abs) => closeOnHisPhone(ctx, abs, { phone, fingers, her, him }));
