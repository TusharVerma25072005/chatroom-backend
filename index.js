const express = require("express");
const WebSocket = require("ws");
const axios = require("axios");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const { PrismaClient } = require("@prisma/client");
const { processImage } = require("./imageProcessor");
const { processAudio } = require("./audioProcessor");

const AUDIO_EXT_MAP = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
  "audio/flac": "flac",
};

const prisma = new PrismaClient();

const SERVER_PORT = process.env.SERVER_PORT || 3000;
const CHAT_PORT = process.env.CHAT_PORT || 3001;
const COMPRESSION_QUALITY = 30;

const app = express();
app.use(express.json());
app.use(cors());

app.use("/uploads", express.static(path.join(__dirname, "uploads")));

const uploadDir = path.join(__dirname, "uploads");
const originalsDir = path.join(__dirname, "uploads", "originals");

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}
if (!fs.existsSync(originalsDir)) {
  fs.mkdirSync(originalsDir);
}

const saveMessageToDB = async (sender, message, type) => {
  try {
    if (!sender || !message || !type) return;

    await prisma.message.create({
      data: {
        sender,
        content: message,
        type,
      },
    });
  } catch (err) {
    console.error("Error saving message to DB:", err);
  }
};

const wss = new WebSocket.Server({
  host: "localhost",
  port: CHAT_PORT,
});

let chatClients = new Map();
let chatHistory = [];
let id = 1;

wss.on("connection", (ws) => {
  ws.on("message", async (message) => {
    try {
      const d = JSON.parse(message.toString());
      const { data, sender, type } = d;

      if (!sender || !type) return;

      let dbContent = "";
      let broadcastContent = "";
      let mediaAnalysis = null;

      if (type === "image") {
        const matches = data.match(/^data:(image\/\w+);base64,(.+)$/);
        if (!matches) return;

        const ext = matches[1].split("/")[1];
        const base64Data = matches[2];
        const timestamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

        // 1. Save the ORIGINAL image to originals/ directory
        const originalFileName = `${timestamp}-original.${ext}`;
        const originalPath = path.join(originalsDir, originalFileName);
        fs.writeFileSync(originalPath, base64Data, "base64");

        // 2. Define the compressed output path
        const compressedFileName = `${timestamp}-compressed.jpg`;
        const compressedPath = path.join(uploadDir, compressedFileName);

        try {
          // 3. Process: extract features → compress → re-extract → compare
          console.log(`[Image Processing] Starting analysis for ${originalFileName}...`);
          mediaAnalysis = await processImage(
            originalPath,
            compressedPath,
            COMPRESSION_QUALITY
          );
          console.log(
            `[Image Processing] Complete. Match: ${mediaAnalysis.comparison.matchingPercentage}%`
          );

          // 4. Read the compressed (decompressed) image as base64 for broadcast
          const compressedBuffer = fs.readFileSync(compressedPath);
          const compressedBase64 = compressedBuffer.toString("base64");
          broadcastContent = `data:image/jpeg;base64,${compressedBase64}`;

          // 5. Save compressed filename to DB
          dbContent = compressedFileName;

          // 6. Save metadata JSON alongside the compressed image
          const metadataFileName = `${timestamp}-compressed.json`;
          const metadataPath = path.join(uploadDir, metadataFileName);
          fs.writeFileSync(
            metadataPath,
            JSON.stringify(
              {
                originalFile: originalFileName,
                compressedFile: compressedFileName,
                timestamp: new Date().toISOString(),
                originalFeatures: mediaAnalysis.originalFeatures,
                compressedFeatures: mediaAnalysis.compressedFeatures,
                comparison: mediaAnalysis.comparison,
              },
              null,
              2
            )
          );
          console.log(`[Image Processing] Metadata saved: ${metadataFileName}`);
        } catch (processingError) {
          // If Python/OpenCV processing fails, fall back to original behavior
          console.error("[Image Processing] Error:", processingError.message);
          console.log("[Image Processing] Falling back to original image...");

          const fallbackFileName = `${timestamp}.${ext}`;
          const fallbackPath = path.join(uploadDir, fallbackFileName);
          fs.writeFileSync(fallbackPath, base64Data, "base64");

          dbContent = fallbackFileName;
          broadcastContent = data;
        }
      } else if (type === "audio") {
        const matches = data.match(/^data:(audio\/[\w.+-]+);base64,(.+)$/);
        if (!matches) return;

        const mime = matches[1];
        const ext = AUDIO_EXT_MAP[mime] || mime.split("/")[1] || "wav";
        const base64Data = matches[2];
        const timestamp = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

        // 1. Save the ORIGINAL audio to originals/ directory
        const originalFileName = `${timestamp}-original.${ext}`;
        const originalPath = path.join(originalsDir, originalFileName);
        fs.writeFileSync(originalPath, base64Data, "base64");

        // 2. Compressed output path (always WAV)
        const compressedFileName = `${timestamp}-compressed.wav`;
        const compressedPath = path.join(uploadDir, compressedFileName);

        try {
          // 3. Process: extract features → compress → re-extract → compare
          console.log(`[Audio Processing] Starting analysis for ${originalFileName}...`);
          mediaAnalysis = await processAudio(originalPath, compressedPath, 8000);
          console.log(
            `[Audio Processing] Complete. Match: ${mediaAnalysis.comparison.matchingPercentage}%`
          );

          // 4. Read the compressed audio as base64 for broadcast
          const compressedBuffer = fs.readFileSync(compressedPath);
          const compressedBase64 = compressedBuffer.toString("base64");
          broadcastContent = `data:audio/wav;base64,${compressedBase64}`;

          // 5. Save compressed filename to DB
          dbContent = compressedFileName;

          // 6. Save metadata JSON
          const metadataFileName = `${timestamp}-compressed.json`;
          const metadataPath = path.join(uploadDir, metadataFileName);
          fs.writeFileSync(
            metadataPath,
            JSON.stringify(
              {
                type: "audio",
                originalFile: originalFileName,
                compressedFile: compressedFileName,
                timestamp: new Date().toISOString(),
                originalFeatures: mediaAnalysis.originalFeatures,
                compressedFeatures: mediaAnalysis.compressedFeatures,
                comparison: mediaAnalysis.comparison,
              },
              null,
              2
            )
          );
          console.log(`[Audio Processing] Metadata saved: ${metadataFileName}`);
        } catch (processingError) {
          console.error("[Audio Processing] Error:", processingError.message);
          console.log("[Audio Processing] Falling back to original audio...");

          const fallbackFileName = `${timestamp}.${ext}`;
          const fallbackPath = path.join(uploadDir, fallbackFileName);
          fs.writeFileSync(fallbackPath, base64Data, "base64");

          dbContent = fallbackFileName;
          broadcastContent = data;
        }
      } else {
        dbContent = data;
        broadcastContent = data;
      }

      const newMessage = {
        id: id++,
        sender,
        content: broadcastContent,
        type,
      };

      // Attach media analysis data if available (image or audio)
      if (mediaAnalysis) {
        newMessage.originalFeatures = mediaAnalysis.originalFeatures;
        newMessage.compressedFeatures = mediaAnalysis.compressedFeatures;
        newMessage.comparison = mediaAnalysis.comparison;
      }

      chatHistory.push(newMessage);
      saveMessageToDB(sender, dbContent, type);

      if (!chatClients.has(ws)) {
        chatClients.set(ws, sender);
      }

      chatClients.forEach((name, client) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify(newMessage));
        }
      });

      if (type === "message" && typeof broadcastContent === "string") {
        const firstToken = broadcastContent.split(" ")[0];

        if (firstToken === "/bot") {
          const botQuestion = broadcastContent.replace("/bot", "").trim().toLowerCase();

          try {
            const result = await prisma.sample.findFirst({
              where: { question: botQuestion },
            });

            const botReply = result
              ? result.answer
              : "Sorry, I don't know the answer to that.";

            const botMessage = {
              id: id++,
              sender: "Bot",
              content: botReply,
              type: "message",
            };

            chatClients.forEach((name, client) => {
              if (client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify(botMessage));
              }
            });

            saveMessageToDB("Bot", botReply, "message");
          } catch (err) {
            console.error("DB query error:", err);
          }
        }
      }
    } catch (err) {
      console.error("Invalid message format", err);
    }
  });

  ws.on("close", () => {
    chatClients.delete(ws);
  });
});

const count = new Map();
count.set("", 0);

app.post("/api/search", async (req, res) => {
  const { search } = req.body;

  let itemcount = count.get(search) || 0;
  itemcount++;
  count.set(search, itemcount);

  let q = "";
  for (let key of count.keys()) {
    if (count.get(key) > count.get(q)) {
      q = key;
    }
  }

  return res.json({
    message: "Your search was recieved successfulyy",
    item: q,
  });
});

app.listen(SERVER_PORT, () => {
  console.log(`Server is running on port ${SERVER_PORT}`);
});