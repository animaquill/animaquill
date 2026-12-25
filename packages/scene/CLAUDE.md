# 场景的页面和运行时（scene）

- 场景和代码声音不能联网，有两道门，**只有第一道是保证**；第二道在不认识 `Connection-Allowlist` 的浏览器里只是尽力，对用户和 AI 的说法不能超过这个。
- 第一道：场景页的响应头只写在 `src/policy.ts` 的 `sceneHeaders`。CSP 管不到 WebRTC 和跳转前的域名查询，靠 `Connection-Allowlist: ()`；发场景页的服务器要把它给的头全部发出去。
- 第二道：`src/runtime/seal.ts` 的 `sealRealm` 在项目代码之前拿掉建立连接的接口，Worker 里也一样。它以文本形式带过去，不能引用外面的东西。
- `src/runtime/frames.ts` 让场景自己开的 `<iframe>` 一律 `sandbox=""`、不运行脚本：里面是另一个没封过的页面，靠塞脚本去封总能绕过。
- 画一帧可能要一秒（没有显卡时），这期间场景答不了看门狗的 `ping`。`src/runtime/transport.ts` 每画完一帧先等一轮消息（`TransportHooks.turn`），再画下一帧：画的时候积下来的改动和跳转只按最新的画一次，`ping` 也就排得上。空着时来的改动照旧当场画，后面紧跟着问它的（画面上有什么字）才问得到新的；播放时不等。新加的会让场景重画的消息都调 `refresh()`，不要绕过它。
- 每条能往外发的路在 `e2e/attacks.ts` 里有一条攻击，想到新的路就加一条。`e2e/network.spec.ts` 要在有非回环网卡的容器里跑，否则“攻击要发得出去”那条会红。
