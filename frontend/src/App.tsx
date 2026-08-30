import { FormEvent, useEffect, useRef, useState } from "react";
import { generateId } from "./id";

type Room = { id: string; name: string; purpose: string };
type Message = { id: string; roomId: string; userId: string; username: string; body: string; createdAt: string; debug: { acceptedByInstanceId: string }; system?: boolean };
type Stats = { instanceId: string; connectedClients: number; connectedClientsInRoom?: number; messagesPerSecond: number; persistedMessageCount: number; currentRoom: string | null; kafkaConnected: boolean };
type ConnectionState = "connecting" | "connected" | "reconnecting";

const API = import.meta.env.VITE_API_URL || "";
const WS = import.meta.env.VITE_WS_URL || `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
const colors = ["#f6c177", "#9ccfd8", "#c4a7e7", "#eb6f92", "#a8d8a2"];

export function App() {
  const [access, setAccess] = useState<"checking" | "required" | "granted">("checking");
  const [password, setPassword] = useState("");
  const [accessError, setAccessError] = useState("");
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomId, setRoomId] = useState("lobby");
  const [messages, setMessages] = useState<Message[]>([]);
  const [username, setUsername] = useState(sessionStorage.getItem("chat-username") ?? "");
  const [draftName, setDraftName] = useState("");
  const [body, setBody] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [connectionId, setConnectionId] = useState("");
  const [connectionInstanceId, setConnectionInstanceId] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);
  const socketRef = useRef<WebSocket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const userId = useRef(sessionStorage.getItem("chat-user-id") ?? generateId());

  useEffect(() => {
    fetch(`${API}/api/access/session`, { credentials: "include" })
      .then((response) => setAccess(response.ok ? "granted" : "required"))
      .catch(() => { setAccessError("The workshop server is unavailable."); setAccess("required"); });
  }, []);
  useEffect(() => { sessionStorage.setItem("chat-user-id", userId.current); }, []);
  useEffect(() => {
    if (access !== "granted") return;
    fetch(`${API}/api/rooms`, { credentials: "include" }).then((r) => r.json()).then(setRooms);
  }, [access]);

  useEffect(() => {
    if (access !== "granted") return;
    let stopped = false;
    let retryTimer = 0;
    fetch(`${API}/api/rooms/${roomId}/messages`, { credentials: "include" }).then((r) => r.json()).then(setMessages);
    function connect() {
      if (stopped) return;
      const socket = new WebSocket(WS);
      socketRef.current = socket;
      socket.onopen = () => socket.send(JSON.stringify({ type: "join", roomId }));
      socket.onclose = () => {
        if (stopped) return;
        setConnectionState("reconnecting");
        setConnectionId("");
        setConnectionInstanceId("");
        retryTimer = window.setTimeout(connect, 1200);
      };
      socket.onmessage = (event) => {
        const update = JSON.parse(event.data);
        if (update.type === "connected" || update.type === "joined") {
          setConnectionState("connected");
          setConnectionId(update.connectionId);
          setConnectionInstanceId(update.instanceId);
        }
        if (update.type === "message" && update.message.roomId === roomId) {
          setMessages((current) => current.some((message) => message.id === update.message.id) ? current : [...current, update.message]);
        }
      };
    }
    setConnectionState("connecting");
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      socketRef.current?.close();
    };
  }, [roomId, access]);

  useEffect(() => {
    if (access !== "granted") return;
    const refresh = () => fetch(`${API}/api/stats?roomId=${roomId}`, { credentials: "include" }).then((r) => r.json()).then(setStats).catch(() => setStats(null));
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [roomId, access]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  function saveName(event: FormEvent) {
    event.preventDefault();
    const clean = draftName.trim();
    if (!clean) return;
    sessionStorage.setItem("chat-username", clean);
    setUsername(clean);
  }

  function addSystemMessage(text: string) {
    setMessages((current) => [...current, {
      id: generateId(), roomId, userId: "system", username: "SYSTEM", body: text,
      createdAt: new Date().toISOString(), debug: { acceptedByInstanceId: connectionInstanceId || "browser" }, system: true
    }]);
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    const clean = body.trim();
    if (!clean || !username) return;
    setBody("");
    if (clean === "/whoami") {
      addSystemMessage(`${username} · #${roomId} · ${connectionId || "no connection"} · ${connectionInstanceId || connectionState}`);
      return;
    }
    if (clean === "/stats") {
      try {
        const response = await fetch(`${API}/api/stats?roomId=${roomId}`, { credentials: "include" });
        if (!response.ok) throw new Error("stats unavailable");
        const live: Stats = await response.json();
        addSystemMessage(`${live.connectedClients} connections · ${live.messagesPerSecond} msg/sec · ${live.persistedMessageCount} persisted · backend ${live.instanceId} · Kafka ${live.kafkaConnected ? "CONNECTED" : "OFF"}`);
      } catch {
        addSystemMessage("Live stats are currently unavailable.");
      }
      return;
    }
    const response = await fetch(`${API}/api/rooms/${roomId}/messages`, {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
      body: JSON.stringify({ id: generateId(), userId: userId.current, username, body: clean })
    });
    if (!response.ok) setBody(clean);
  }

  async function submitAccess(event: FormEvent) {
    event.preventDefault();
    setAccessError("");
    try {
      const response = await fetch(`${API}/api/access/session`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({ password })
      });
      const result = await response.json();
      if (!response.ok) return setAccessError(result.error ?? "Workshop access was rejected.");
      setPassword("");
      setAccess("granted");
    } catch {
      setAccessError("The workshop server is unavailable.");
    }
  }

  if (access !== "granted") return <AccessGate checking={access === "checking"} password={password} setPassword={setPassword} error={accessError} submit={submitAccess} />;
  if (!username) return <NameGate draftName={draftName} setDraftName={setDraftName} submit={saveName} />;
  const currentRoom = rooms.find((room) => room.id === roomId);
  const connected = connectionState === "connected";

  return <main className={`shell ${panelOpen ? "panel-open" : ""}`}>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">B</span><div><strong>BUILD AT SCALE LIVE</strong><small>The live workshop network.</small></div></div>
      <div className="section-label">WORKSHOP ROOMS</div>
      <nav>{rooms.map((room) => <button title={room.purpose} className={room.id === roomId ? "active" : ""} key={room.id} onClick={() => setRoomId(room.id)}><span>#</span>{room.name}</button>)}</nav>
      <div className={`presence-card ${connected ? "" : "offline"}`}><span className="pulse"/><div><strong>{connected ? `${stats?.connectedClients ?? 0} connected` : connectionState}</strong><small>{connected ? `via ${connectionInstanceId}` : "WebSocket connection"}</small></div></div>
      <div className="profile"><span className="avatar" style={{ background: colors[username.length % colors.length] }}>{username[0].toUpperCase()}</span><div><strong>{username}</strong><small>Workshop participant</small></div></div>
    </aside>

    <section className="chat">
      <header><div><span className="eyebrow">WORKSHOP ROOM</span><h1># {roomId}</h1><small>{currentRoom?.purpose}</small></div><button className="engineering-toggle" onClick={() => setPanelOpen(!panelOpen)}>Live system <span>⌘</span></button></header>
      <div className="connection-strip"><span className={connected ? "connected" : ""}/>{connected ? `CONNECTED · ${connectionInstanceId}` : connectionState.toUpperCase()}</div>
      <div className="messages">{messages.length === 0 && <div className="empty"><span>#</span><h2>Welcome to {roomId}</h2><p>{currentRoom?.purpose ?? "Start the workshop conversation."}</p></div>}
        {messages.map((message, index) => {
          const previous = messages[index - 1];
          const grouped = !message.system && !previous?.system && previous?.userId === message.userId && Date.parse(message.createdAt) - Date.parse(previous.createdAt) < 300000;
          return <article className={`${grouped ? "grouped " : ""}${message.system ? "system" : ""}`} key={message.id}>
            {!grouped && <span className="avatar" style={{ background: message.system ? "#ffbf47" : colors[message.username.length % colors.length] }}>{message.system ? "!" : message.username[0].toUpperCase()}</span>}
            <div>{!grouped && <div className="message-meta"><strong>{message.username}</strong><time>{new Date(message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time></div>}<p>{message.body}</p></div>
          </article>;
        })}<div ref={bottomRef}/></div>
      <form className="composer" onSubmit={sendMessage}><input value={body} onChange={(e) => setBody(e.target.value)} placeholder={`Message #${roomId} or try /whoami`} maxLength={2000}/><button disabled={!body.trim()} aria-label="Send message">↑</button></form>
    </section>

    <aside className="engineering"><div className="panel-title"><div><span className="eyebrow">LIVE SYSTEM</span><h2>Workshop network</h2></div><button onClick={() => setPanelOpen(false)}>×</button></div>
      <div className={`health ${connected && stats ? "healthy" : "unhealthy"}`}><span/><div><strong>{connected && stats ? "WebSocket connected" : connectionState}</strong><small>{connected ? connectionId : "Waiting for backend"}</small></div></div>
      <Metric label="CONNECTIONS" value={String(stats?.connectedClients ?? "—")} note="On the responding instance" />
      <Metric label="MESSAGES / SEC" value={String(stats?.messagesPerSecond ?? "—")} note="Accepted in the last second" />
      <Metric label="PERSISTED MESSAGES" value={String(stats?.persistedMessageCount ?? "—")} note="PostgreSQL total" />
      <div className="instance"><span className="section-label">WEBSOCKET INSTANCE</span><code>{connectionInstanceId || "connecting…"}</code><p>This is the real backend holding this browser's socket.</p></div>
      <div className="room-debug"><span className="section-label">SHARED DELIVERY</span><strong>Kafka {stats?.kafkaConnected ? "CONNECTED" : "OFF"}</strong><small># {roomId} · {stats?.connectedClientsInRoom ?? 0} local subscriber(s)</small></div>
      <div className="version-note"><span>LIVE</span><p>Messages persist in PostgreSQL and fan out through Kafka to every chat instance.</p></div>
    </aside>
  </main>;
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) { return <div className="metric"><span className="section-label">{label}</span><strong>{value}</strong><small>{note}</small></div>; }
function AccessGate({ checking, password, setPassword, error, submit }: { checking: boolean; password: string; setPassword: (value: string) => void; error: string; submit: (event: FormEvent) => void }) { return <main className="name-gate"><div className="gate-card"><span className="brand-mark large">B</span><span className="eyebrow">BUILD AT SCALE LIVE</span><h1>Workshop access</h1><p>{checking ? "Checking your workshop session…" : "Enter the shared password provided by your instructor."}</p>{!checking && <form onSubmit={submit}><label htmlFor="workshop-password">WORKSHOP PASSWORD</label><input id="workshop-password" type="password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password"/><button disabled={!password}>Continue <span>→</span></button>{error && <div className="gate-error" role="alert">{error}</div>}</form>}<small>Access is remembered for eight hours.</small></div></main>; }
function NameGate({ draftName, setDraftName, submit }: { draftName: string; setDraftName: (value: string) => void; submit: (event: FormEvent) => void }) { return <main className="name-gate"><div className="gate-card"><span className="brand-mark large">B</span><span className="eyebrow">BUILD AT SCALE LIVE</span><h1>Join the workshop network</h1><p>Choose a display name. You will arrive in #lobby—no account required.</p><form onSubmit={submit}><label htmlFor="name">DISPLAY NAME</label><input id="name" autoFocus maxLength={40} value={draftName} onChange={(e) => setDraftName(e.target.value)} placeholder="e.g. Ada"/><button>Enter #lobby <span>→</span></button></form><small>The live workshop network.</small></div></main>; }
