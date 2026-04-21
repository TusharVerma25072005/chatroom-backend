const WebSocket = require("ws");
const readline = require("readline");

const ws = new WebSocket("ws://localhost:3001");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

ws.on("open", () => {
  console.log("Connected to chat server 💬");

  rl.on("line", (input) => {
    ws.send(input);
  });
});

ws.on("message", (data) => {
  console.log("Server:", data.toString());
});

ws.on("close", () => {
  console.log("Disconnected");
});