const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");

const app = express();
app.use(cors({origin:"*"}));
app.get("/", (_,res)=>res.json({name:"Mytro API",status:"ok"}));

const server = http.createServer(app);
const io = new Server(server,{cors:{origin:"*",methods:["GET","POST"]}});

const messages = new Map();
const voiceRooms = new Map();
const users = new Map();

io.on("connection", socket => {
  socket.on("user:join", ({clientId,username}) => {
    users.set(socket.id,{clientId,username});
  });

  socket.on("channel:history", channel => {
    socket.emit("chat:history",{channel,messages:messages.get(channel)||[]});
  });

  socket.on("chat:send", ({channel,text}) => {
    const user=users.get(socket.id);
    if(!user || typeof text!=="string") return;
    const clean=text.trim().slice(0,2000);
    if(!clean)return;
    const msg={id:crypto.randomUUID(),channel,username:user.username,text:clean,createdAt:Date.now()};
    const arr=messages.get(channel)||[];
    arr.push(msg); if(arr.length>200)arr.shift();
    messages.set(channel,arr);
    io.emit("chat:message",msg);
  });

  socket.on("voice:join", ({room,clientId,username}) => {
    if(typeof room!=="string")return;
    socket.data.voiceRoom=room;
    const roomUsers=voiceRooms.get(room)||new Map();
    const existing=[...roomUsers.values()];
    roomUsers.set(socket.id,{clientId,username,socketId:socket.id});
    voiceRooms.set(room,roomUsers);
    socket.join("voice:"+room);
    socket.emit("voice:users",{users:existing});
    socket.to("voice:"+room).emit("voice:user-joined",{clientId,username});
  });

  socket.on("voice:leave", ({room}) => leaveVoice(socket,room));
  socket.on("voice:ready", ()=>{});

  for (const event of ["voice:offer","voice:answer","voice:ice"]) {
    socket.on(event, payload => {
      const target=io.sockets.sockets.get(payload.to);
      if(target) target.emit(event,{...payload,from:socket.id});
    });
  }

  socket.on("soundboard:play", ({room,url}) => {
    if(typeof url!=="string" || !/^https?:\/\//.test(url))return;
    socket.to("voice:"+room).emit("soundboard:play",{url});
  });

  socket.on("disconnect",()=>{
    const room=socket.data.voiceRoom;
    if(room) leaveVoice(socket,room);
    users.delete(socket.id);
  });
});

function leaveVoice(socket,room) {
  const r=voiceRooms.get(room); if(!r)return;
  const u=r.get(socket.id);
  r.delete(socket.id);
  socket.leave("voice:"+room);
  socket.to("voice:"+room).emit("voice:user-left",{clientId:u?.clientId});
  if(!r.size)voiceRooms.delete(room);
  else voiceRooms.set(room,r);
  socket.data.voiceRoom=null;
}

const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`Mytro backend listening on ${PORT}`));
