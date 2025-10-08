const express = require("express");
const multer = require("multer");
const JSZip = require("jszip");
const { createCanvas, loadImage } = require("canvas");
const path = require("path");

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

// 用于保存进度信息
let progressStatus = {
  total: 0, // 总图片数量
  loaded: 0, // 已处理完成的图片数量
  message: "等待上传...",
};

// 提供前端 HTML
app.use(express.static("."));

// 判断文件是否为图片
function isImageFilename(name) {
  return /\.(jpe?g|png|gif|bmp|webp|svg)$/i.test(name);
}

// 提供进度查询接口
app.get("/progress", (req, res) => {
  res.json(progressStatus);
});

// 上传文件并生成蚊香图
app.post("/generate", upload.array("files"), async (req, res) => {
  try {
    const files = req.files;
    const r0 = Number(req.body.r0) || 80;
    const ringGap = Number(req.body.ringGap) || 90;
    const thumbSize = Number(req.body.thumbSize) || 64;
    const canvasSize = Number(req.body.canvasSize) || 2000;

    progressStatus = { total: 0, loaded: 0, message: "开始解析文件..." };

    // 第一步：统计总图片数量
    for (const file of files) {
      if (/\.zip$/i.test(file.originalname)) {
        const zip = await JSZip.loadAsync(file.buffer);
        const entries = Object.values(zip.files).filter(
          (e) => !e.dir && isImageFilename(e.name),
        );
        progressStatus.total += entries.length;
      } else if (isImageFilename(file.originalname)) {
        progressStatus.total += 1;
      }
    }

    if (progressStatus.total === 0) {
      return res.status(400).send("没有有效图片可生成蚊香图");
    }

    progressStatus.message = "开始加载图片...";

    // 第二步：并行加载图片
    const imagePromises = files.map(async (file) => {
      if (/\.zip$/i.test(file.originalname)) {
        const zip = await JSZip.loadAsync(file.buffer);
        const entries = Object.values(zip.files).filter(
          (e) => !e.dir && isImageFilename(e.name),
        );
        const imgs = await Promise.all(
          entries.map(async (e) => {
            try {
              const buf = await e.async("nodebuffer");
              const img = await loadImage(buf);
              progressStatus.loaded++;
              progressStatus.message = `加载图片 ${progressStatus.loaded}/${progressStatus.total}`;
              return img;
            } catch (err) {
              console.warn(`图片 ${e.name} 加载失败，已跳过`, err.message);
              progressStatus.loaded++;
              return null;
            }
          }),
        );
        return imgs.filter(Boolean);
      } else if (isImageFilename(file.originalname)) {
        try {
          const img = await loadImage(file.buffer);
          progressStatus.loaded++;
          progressStatus.message = `加载图片 ${progressStatus.loaded}/${progressStatus.total}`;
          return [img];
        } catch (err) {
          console.warn(
            `图片 ${file.originalname} 加载失败，已跳过`,
            err.message,
          );
          progressStatus.loaded++;
          return [];
        }
      } else {
        return [];
      }
    });

    // 等待所有图片加载完成
    const results = await Promise.all(imagePromises);
    const loadedImages = results.flat();

    if (loadedImages.length === 0) {
      return res.status(400).send("没有有效图片可生成蚊香图");
    }

    progressStatus.message = "开始绘制蚊香图...";

    // 第三步：绘制蚊香图
    const canvas = createCanvas(canvasSize, canvasSize);
    const ctx = canvas.getContext("2d");
    //画布颜色
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvasSize, canvasSize);
    //画布中心点
    const cx = canvasSize / 2;
    const cy = canvasSize / 2;
    // 初始化图片索引和环索引
    let idx = 0; // 当前正在绘制的图片在 loadedImages 中的索引
    let ringIndex = 0; // 当前绘制的是第几层圆环（第0层是内圈）

    while (idx < loadedImages.length) {
      const r = r0 + ringIndex * ringGap;
      const gap = Math.max(1.5, Math.floor(thumbSize * 0.05));
      const circumference = 2 * Math.PI * r;
      const per = thumbSize + gap;
      let count = Math.max(1, Math.floor(circumference / per));
      if (r < thumbSize / 2) count = 1;
      count = Math.min(count, loadedImages.length - idx);

      for (let i = 0; i < count && idx < loadedImages.length; i++, idx++) {
        const theta = (i / count) * 2 * Math.PI;
        const x = cx + r * Math.cos(theta);
        const y = cy + r * Math.sin(theta);

        const img = loadedImages[idx];
        const scale = thumbSize / Math.max(img.width, img.height);
        const dw = Math.round(img.width * scale);
        const dh = Math.round(img.height * scale);

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(theta + Math.PI / 2); // 图片朝外旋转
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }

      ringIndex++;
      if (r + thumbSize / 2 > Math.min(cx, cy)) break;
    }

    // 绘制中心点
    // ctx.fillStyle = "#111";
    // ctx.beginPath();
    // ctx.arc(cx, cy, Math.max(6, thumbSize / 6), 0, Math.PI * 2);
    // ctx.fill();

    progressStatus.message = "绘制完成";
    progressStatus.loaded = progressStatus.total;

    // 返回 PNG 流
    res.setHeader("Content-Type", "image/png");
    canvas.createPNGStream().pipe(res);
  } catch (err) {
    console.error("生成蚊香图失败", err);
    res.status(500).send("服务器生成失败: " + err.message);
  }
});

// 启动服务
const PORT = 3000;
app.listen(PORT, () =>
  console.log(`Server running at http://localhost:${PORT}`),
);
