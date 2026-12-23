# 一百年的气温

横屏 30 秒，没有配音。暖黑的底，一百根竖条，一根是一年；高低和颜色都由数据算出来，别的东西不用颜色。标题和句子用思源宋体，数字用思源黑体的细体。

- 数据只写在 `code/data.js`，换成别的数据，五个场景一起变。竖条的位置、高低和颜色在 `code/bars.js`，所以每一段接得上，像一个镜头。
- 六档颜色是每个片段的参数，要改就五个片段一起改。
- 不加网格线、卡片和图例。

## 数据

- 来源：NASA 戈达德太空研究所（GISS）的 GISTEMP v4，全球陆地和海洋的年平均（表 `GLB.Ts+dSST`，J-D 一列），2026 年 12 月取。https://data.giss.nasa.gov/gistemp/
- 数值是和 1951–1980 年平均值的差，单位 ℃，不是气温本身。
- 这是美国政府机构的数据，在美国属于公有领域；使用时请写明来源。引用：GISTEMP Team, GISS Surface Temperature Analysis (GISTEMP), version 4, NASA Goddard Institute for Space Studies.
- “最热的 11 年，全在 2015 年以来”（2015 年也在里面）和“2024 年最热”：从 1880 年有记录算起，按这份表。
- “最近十年高了约 1.2℃”：2016–2025 年平均约 +1.0，1926–1935 年平均约 −0.2。
- 末尾的满屏条纹借鉴 Ed Hawkins 的“气温条纹”（warming stripes，showyourstripes.info），画面是这里自己画的。
