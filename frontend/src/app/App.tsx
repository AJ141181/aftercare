import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Activity, AlertCircle, ArrowLeft, ArrowRight, Brain, CheckCircle, CheckCircle2,
  ChevronDown, ChevronRight, ClipboardCopy, Clock, Download, Eye, FileImage,
  FileText, Headphones, History, Image, LayoutDashboard, Loader2, Lock,
  LogOut, Mic, Pause, Play, Plus, QrCode, RotateCcw, Send, Settings,
  Shield, ThumbsUp, TrendingUp, User, Users, Video, Volume2, XCircle, Zap,
  FileBadge, Smartphone, ExternalLink, Bell, Search, ChevronLeft,
  Upload, X,
} from "lucide-react";

/* MARKER-MAKE-KIT-INVOKED */

import * as api from "../lib/api";
import { extractFileText, parseDischarge, ACCEPT_ATTR } from "../lib/extract";

// ─── Types ────────────────────────────────────────────────────────────────────
type Role = "admin" | "doctor" | "patient";
type AdminView = "dashboard" | "new-packet" | "history" | "users" | "settings";
type AdminStep = "input" | "pipeline" | "review" | "delivery";
type DoctorView = "dashboard" | "review" | "history";
type PatientView = "packets" | "detail";

interface DischargeData {
  patientName: string; language: string; readingLevel: string; rawSummary: string;
  modalities?: string[];
  doctor?: string; providerName?: string; providerAddress?: string;
  mrn?: string; age?: string; admissionDate?: string; dischargeDate?: string;
  summaryDate?: string; contactNumber?: string; email?: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const F = "var(--font-sans)";
const LANGUAGES = ["English","Spanish","French","Vietnamese","Mandarin","Arabic","Hindi","Portuguese"];
const READING_LEVELS = ["Grade 4 (Elementary)","Grade 6 (Middle School)","Grade 8 (High School)","Grade 12 (Advanced)"];

const MOCK_PACKETS = [
  { id:"PKT-0042", patient:"James Mitchell, 58M", patientId:"PT-1042", diagnosis:"Post-op Hip Replacement",        status:"review",    language:"English",    date:"Jul 27",  modalities:["Script","Video","Audio"],              runId:"run_a3f9c2" },
  { id:"PKT-0041", patient:"Maria Garcia, 44F",   patientId:"PT-0987", diagnosis:"Type 2 Diabetes — Initial Mgmt", status:"approved",  language:"Spanish",    date:"Jul 26",  modalities:["Script","Diagrams","Video","Audio"],   runId:"run_b7e1d4" },
  { id:"PKT-0040", patient:"Anh Tran, 32F",       patientId:"PT-0755", diagnosis:"CHF Discharge",                  status:"review",    language:"Vietnamese", date:"Jul 26",  modalities:["Script","Video"],                      runId:"run_c2a8f5" },
  { id:"PKT-0039", patient:"Robert Kim, 71M",     patientId:"PT-0621", diagnosis:"COPD Exacerbation",              status:"approved",  language:"English",    date:"Jul 25",  modalities:["Script","Diagrams","Audio"],           runId:"run_d5b3e7" },
  { id:"PKT-0038", patient:"Sofia Patel, 29F",    patientId:"PT-0590", diagnosis:"Post-partum Care",               status:"approved",  language:"Hindi",      date:"Jul 24",  modalities:["Script","Diagrams","Video","Audio"],   runId:"run_e8c1f2" },
];

const MOCK_PATIENT_PACKETS = [
  { id:"PKT-0041", diagnosis:"Type 2 Diabetes — Initial Management", date:"Jul 26, 2026", doctor:"Dr. Sarah Chen", status:"approved", assets:[
    { type:"script",   label:"Care Instructions",     duration:"5 min read" },
    { type:"video",    label:"Animated Walkthrough",  duration:"64s" },
    { type:"audio",    label:"Audio Narration",       duration:"73s" },
    { type:"diagrams", label:"Visual Diagrams",       count:"6 illustrations" },
    { type:"captions", label:"Accessibility Guide",   duration:"Full captions" },
  ]},
  { id:"PKT-0035", diagnosis:"Annual Diabetes Check-up", date:"Jun 12, 2026", doctor:"Dr. Sarah Chen", status:"approved", assets:[
    { type:"script",   label:"Care Instructions",     duration:"4 min read" },
    { type:"audio",    label:"Audio Narration",       duration:"58s" },
  ]},
];

const PIPELINE_STEPS = [
  { id:"llm",    label:"Plain-Language Script",  desc:"Rewriting clinical text to Grade 6 level",            icon:<Brain size={18}/>,      model:"GPT-5.6 Terra",     fallback:"GPT-5.6 Luna",     ms:3000, out:"847 words · Grade 6 FK verified",                   color:"var(--primary)" },
  { id:"image",  label:"Instructional Diagrams", desc:"Generating illustrated step diagrams",                icon:<FileImage size={18}/>,  model:"Seedream 5.0",      fallback:"FLUX-Kontext Pro", ms:4200, out:"6 diagrams · medication, wound care, mobility",    color:"var(--info)" },
  { id:"video",  label:"Animated Walkthrough",   desc:"Producing a ~60s animated care walkthrough",         icon:<Video size={18}/>,      model:"Kling V2.1",        fallback:"Veo 3",            ms:7500, out:"64s MP4 · 1080p H.264 · subtitles",               color:"var(--optum-navy)" },
  { id:"audio",  label:"Narrated Audio",         desc:"Text-to-speech in patient's language",               icon:<Mic size={18}/>,        model:"ElevenLabs TTS v3", fallback:"MiniMax TTS",      ms:2800, out:"73s MP3 · Spanish (Castilian) · 128kbps",         color:"var(--success)" },
  { id:"vision", label:"Accessibility Captions", desc:"Auto-generating alt-text and closed captions",      icon:<Eye size={18}/>,        model:"GPT-5.6 Luna",      fallback:"Llama-3.3-70B",    ms:2200, out:"WCAG 2.2 AA · alt-text all diagrams",              color:"#8B5CF6" },
];

const SAMPLE_SCRIPT = `Dear James,

You recently had a hip replacement surgery. Here is what you need to know to recover safely at home.

YOUR MEDICINES
• Oxycodone — for pain only. Max 4 pills/day. Do not drive while taking.
• Aspirin 81mg — 1 pill daily for 6 weeks. Prevents blood clots.
• Enoxaparin — 1 belly shot daily for 10 days.
• Pantoprazole — 1 pill daily to protect your stomach.

MOVING SAFELY
• Use your walker every time you stand or walk.
• Do not bend your hip more than 90° for 6 weeks.

CALL 911 IMMEDIATELY IF:
• Sudden chest pain or trouble breathing.
• Leg becomes very swollen, red, or warm.

NEXT APPOINTMENT: Dr. Chen in 2 weeks — call 555-0192.`;

// ─── Shared Styles ────────────────────────────────────────────────────────────
const card: React.CSSProperties = { background:"var(--card)", border:"1px solid var(--border)", borderRadius:"var(--radius)" };
const inp: React.CSSProperties = { width:"100%", padding:"8px 12px", border:"1px solid var(--border)", borderRadius:"var(--radius-md)", background:"var(--input-background)", color:"var(--foreground)", fontFamily:F, fontSize:14, outline:"none", boxSizing:"border-box" };
const lbl: React.CSSProperties = { display:"block", fontSize:13, fontWeight:500, color:"var(--foreground)", marginBottom:5, fontFamily:F };

// ─── Shared Components ────────────────────────────────────────────────────────
function Btn({ children, onClick, variant = "primary", size = "md", disabled, type = "button", style }: { children: React.ReactNode; onClick?: () => void; variant?: "primary"|"ghost"|"danger"|"outline"; size?: "sm"|"md"; disabled?: boolean; type?: "button"|"submit"; style?: React.CSSProperties }) {
  const base: React.CSSProperties = { display:"flex", alignItems:"center", gap:6, border:"none", borderRadius:"var(--radius-md)", cursor: disabled ? "not-allowed" : "pointer", fontFamily:F, fontWeight:600, opacity: disabled ? 0.6 : 1, transition:"background 0.15s", ...style };
  const sizes = { sm: { padding:"6px 13px", fontSize:12 }, md: { padding:"9px 20px", fontSize:14 } };
  const variants: Record<string, React.CSSProperties> = {
    primary: { background:"var(--primary)", color:"#fff" },
    ghost:   { background:"transparent", color:"var(--muted-foreground)", border:"1px solid var(--border)" },
    danger:  { background:"transparent", color:"var(--destructive)", border:"1px solid var(--destructive)" },
    outline: { background:"transparent", color:"var(--foreground)", border:"1px solid var(--border)" },
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled}
      style={{ ...base, ...sizes[size], ...variants[variant] }}
      onMouseEnter={(e) => { if(!disabled && variant==="primary") e.currentTarget.style.background="var(--primary-hover)"; }}
      onMouseLeave={(e) => { if(!disabled && variant==="primary") e.currentTarget.style.background="var(--primary)"; }}
    >{children}</button>
  );
}

function Tag({ label, color = "blue" }: { label: string; color?: "blue"|"green"|"orange"|"gray" }) {
  const map = { blue:["var(--secondary)","var(--secondary-foreground)"], green:["var(--success-bg)","var(--success)"], orange:["var(--accent)","var(--accent-foreground)"], gray:["var(--muted)","var(--muted-foreground)"] };
  const [bg, fg] = map[color];
  return <span style={{ fontSize:11, padding:"2px 8px", borderRadius:20, background:bg, color:fg, fontFamily:F, fontWeight:600, whiteSpace:"nowrap" }}>{label}</span>;
}

function StatusPill({ status }: { status: string }) {
  const cfg: Record<string, { bg: string; color: string; icon: React.ReactNode }> = {
    approved: { bg:"var(--success-bg)",  color:"var(--success)",    icon:<CheckCircle size={11}/> },
    review:   { bg:"var(--info-bg)",     color:"var(--info)",       icon:<Eye size={11}/> },
    pending:  { bg:"var(--warning-bg)",  color:"var(--warning)",    icon:<Clock size={11}/> },
    rejected: { bg:"rgba(196,0,0,0.08)", color:"var(--destructive)", icon:<XCircle size={11}/> },
    generating:{ bg:"var(--accent)",    color:"var(--primary)",    icon:<Loader2 size={11}/> },
  };
  const c = cfg[status] || cfg.pending;
  return (
    <span style={{ display:"inline-flex", alignItems:"center", gap:4, fontSize:12, fontFamily:F, fontWeight:600, color:c.color, background:c.bg, padding:"3px 9px", borderRadius:20, border:`1px solid ${c.color}22` }}>
      {c.icon}{status.charAt(0).toUpperCase()+status.slice(1)}
    </span>
  );
}

function NavSidebar({ role, items, active, onNav, onLogout, name }: {
  role: Role; items: { id: string; label: string; icon: React.ReactNode; badge?: number }[];
  active: string; onNav: (id: string) => void; onLogout: () => void; name: string;
}) {
  const roleLabel = { admin:"System Admin", doctor:"Clinician", patient:"Patient" }[role];
  const roleColor = { admin:"var(--primary)", doctor:"var(--info)", patient:"var(--success)" }[role];

  return (
    <aside style={{ width:228, minHeight:"100vh", background:"var(--sidebar)", display:"flex", flexDirection:"column", flexShrink:0 }}>
      {/* Header */}
      <div style={{ background:"var(--optum-navy)" }}>
        <div style={{ height:4, background: roleColor }} />
        <div style={{ padding:"14px 16px 12px", display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:34, height:34, borderRadius:"var(--radius)", background:roleColor, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            <Activity size={17} color="#fff"/>
          </div>
          <div>
            <div style={{ fontFamily:F, fontWeight:700, fontSize:14, color:"#fff", lineHeight:1.1 }}>AfterCare</div>
            <div style={{ fontSize:10, color:"rgba(255,255,255,0.55)", fontFamily:F, letterSpacing:"0.05em", textTransform:"uppercase" }}>by Optum</div>
          </div>
        </div>
        {/* User chip */}
        <div style={{ margin:"0 10px 12px", background:"rgba(255,255,255,0.08)", borderRadius:"var(--radius)", padding:"8px 10px", display:"flex", alignItems:"center", gap:8 }}>
          <div style={{ width:28, height:28, borderRadius:"50%", background:roleColor, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            <User size={14} color="#fff"/>
          </div>
          <div style={{ minWidth:0 }}>
            <div style={{ fontSize:12, fontWeight:600, color:"#fff", fontFamily:F, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{name}</div>
            <div style={{ fontSize:10, color:"rgba(255,255,255,0.55)", fontFamily:F }}>{roleLabel}</div>
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav style={{ flex:1, padding:"10px 8px" }}>
        {items.map((item) => {
          const isActive = active === item.id;
          return (
            <button key={item.id} onClick={() => onNav(item.id)}
              style={{ width:"100%", display:"flex", alignItems:"center", gap:9, padding:"9px 11px", borderRadius:"var(--radius)", border:"none", background: isActive ? roleColor : "transparent", color: isActive ? "#fff" : "rgba(255,255,255,0.6)", cursor:"pointer", marginBottom:3, fontFamily:F, fontSize:13, fontWeight: isActive ? 600 : 400, textAlign:"left", justifyContent:"flex-start", transition:"all 0.12s" }}
              onMouseEnter={(e) => { if(!isActive){ e.currentTarget.style.background="var(--sidebar-accent)"; e.currentTarget.style.color="#fff"; } }}
              onMouseLeave={(e) => { if(!isActive){ e.currentTarget.style.background="transparent"; e.currentTarget.style.color="rgba(255,255,255,0.6)"; } }}
            >
              <span style={{ flexShrink:0 }}>{item.icon}</span>
              <span style={{ flex:1 }}>{item.label}</span>
              {item.badge ? <span style={{ fontSize:10, background:"var(--primary)", color:"#fff", borderRadius:20, padding:"1px 6px", fontWeight:700 }}>{item.badge}</span> : null}
            </button>
          );
        })}
      </nav>

      {/* Logout */}
      <div style={{ padding:"10px 8px", borderTop:"1px solid var(--sidebar-border)" }}>
        <button onClick={onLogout} style={{ width:"100%", display:"flex", alignItems:"center", gap:9, padding:"9px 11px", borderRadius:"var(--radius)", border:"none", background:"transparent", color:"rgba(255,255,255,0.5)", cursor:"pointer", fontFamily:F, fontSize:13 }}
          onMouseEnter={(e) => { e.currentTarget.style.background="rgba(255,255,255,0.08)"; e.currentTarget.style.color="#fff"; }}
          onMouseLeave={(e) => { e.currentTarget.style.background="transparent"; e.currentTarget.style.color="rgba(255,255,255,0.5)"; }}
        ><LogOut size={15}/>Sign Out</button>
      </div>
    </aside>
  );
}

function PageBanner({ color, eyebrow, title, subtitle, right }: { color: string; eyebrow?: string; title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <div style={{ background:color, padding:"20px 32px", display:"flex", alignItems:"flex-start", justifyContent:"space-between", flexShrink:0 }}>
      <div>
        {eyebrow && <p style={{ color:"rgba(255,255,255,0.7)", fontSize:11, fontFamily:F, margin:"0 0 3px", textTransform:"uppercase", letterSpacing:"0.06em" }}>{eyebrow}</p>}
        <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:20, margin:0 }}>{title}</h1>
        {subtitle && <p style={{ color:"rgba(255,255,255,0.8)", fontSize:13, fontFamily:F, margin:"4px 0 0" }}>{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  ROLE LOGIN SCREEN
// ════════════════════════════════════════════════════════════════════════════
function LoginScreen({ onLogin }: { onLogin: (role: Role, name: string) => void }) {
  const [selected, setSelected] = useState<Role | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");

  const roles: { id: Role; label: string; sub: string; icon: React.ReactNode; color: string; nameLabel: string; showCode?: boolean }[] = [
    { id:"admin",   label:"System Admin",   sub:"Full platform access — packets, users, system health",    icon:<Settings size={28}/>,  color:"var(--primary)",    nameLabel:"Admin Name" },
    { id:"doctor",  label:"Clinician",      sub:"Review and approve generated care packets for patients",   icon:<User size={28}/>,      color:"var(--info)",       nameLabel:"Clinician Name" },
    { id:"patient", label:"Patient",        sub:"Access your personal care packets and health instructions", icon:<Users size={28}/>,     color:"var(--success)",    nameLabel:"Your Name", showCode:true },
  ];

  const selected_ = roles.find((r) => r.id === selected);

  return (
    <div style={{ minHeight:"100vh", background:"var(--background)", display:"flex", flexDirection:"column" }}>
      {/* Top bar */}
      <div style={{ background:"var(--optum-navy)" }}>
        <div style={{ height:4, background:"var(--primary)" }}/>
        <div style={{ padding:"14px 32px", display:"flex", alignItems:"center", gap:12 }}>
          <div style={{ width:32, height:32, borderRadius:"var(--radius)", background:"var(--primary)", display:"flex", alignItems:"center", justifyContent:"center" }}>
            <Activity size={16} color="#fff"/>
          </div>
          <div>
            <span style={{ fontFamily:F, fontWeight:700, fontSize:15, color:"#fff" }}>AfterCare</span>
            <span style={{ fontFamily:F, fontSize:11, color:"rgba(255,255,255,0.5)", marginLeft:8, textTransform:"uppercase", letterSpacing:"0.05em" }}>by Optum</span>
          </div>
        </div>
      </div>

      {/* Hero */}
      <div style={{ background:"linear-gradient(135deg, var(--optum-navy) 0%, #0d3b9e 100%)", padding:"40px 32px 36px" }}>
        <div style={{ maxWidth:640, margin:"0 auto", textAlign:"center" }}>
          <div style={{ display:"inline-flex", alignItems:"center", gap:7, background:"rgba(255,255,255,0.1)", borderRadius:20, padding:"5px 14px", marginBottom:16 }}>
            <Shield size={13} color="var(--primary)"/>
            <span style={{ fontSize:12, color:"rgba(255,255,255,0.85)", fontFamily:F, fontWeight:500 }}>HIPAA-Compliant · Provenance-Verified</span>
          </div>
          <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:28, margin:"0 0 10px", lineHeight:1.2 }}>Welcome to AfterCare</h1>
          <p style={{ color:"rgba(255,255,255,0.75)", fontSize:15, fontFamily:F, margin:0, lineHeight:1.6 }}>
            AI-generated, clinician-approved discharge care packets — personalized for every patient.
          </p>
        </div>
      </div>

      {/* Portal cards */}
      <div style={{ flex:1, padding:"36px 32px", maxWidth:840, margin:"0 auto", width:"100%" }}>
        {!selected ? (
          <>
            <p style={{ fontSize:14, color:"var(--muted-foreground)", fontFamily:F, textAlign:"center", marginBottom:24 }}>Select your portal to continue</p>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:18 }}>
              {roles.map((r) => (
                <button key={r.id} onClick={() => setSelected(r.id)}
                  style={{ ...card, padding:"28px 22px", border:"2px solid var(--border)", cursor:"pointer", textAlign:"left", background:"var(--card)", transition:"all 0.15s", display:"flex", flexDirection:"column", gap:14 }}
                  onMouseEnter={(e) => { e.currentTarget.style.border=`2px solid ${r.color}`; e.currentTarget.style.boxShadow=`0 4px 20px ${r.color}22`; }}
                  onMouseLeave={(e) => { e.currentTarget.style.border="2px solid var(--border)"; e.currentTarget.style.boxShadow="none"; }}
                >
                  <div style={{ width:52, height:52, borderRadius:12, background:r.color, display:"flex", alignItems:"center", justifyContent:"center", color:"#fff" }}>{r.icon}</div>
                  <div>
                    <div style={{ fontFamily:F, fontWeight:700, fontSize:16, color:"var(--foreground)", marginBottom:5 }}>{r.label}</div>
                    <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F, lineHeight:1.5 }}>{r.sub}</div>
                  </div>
                  <div style={{ display:"flex", alignItems:"center", gap:5, color:r.color, fontFamily:F, fontSize:13, fontWeight:600, marginTop:"auto" }}>
                    Sign in as {r.label} <ChevronRight size={15}/>
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div style={{ maxWidth:400, margin:"0 auto" }}>
            <button onClick={() => setSelected(null)} style={{ display:"flex", alignItems:"center", gap:6, background:"none", border:"none", color:"var(--muted-foreground)", cursor:"pointer", fontFamily:F, fontSize:13, marginBottom:20, padding:0 }}>
              <ArrowLeft size={14}/>Back to portal selection
            </button>
            <div style={{ ...card, padding:"28px" }}>
              <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:22, paddingBottom:18, borderBottom:"1px solid var(--border)" }}>
                <div style={{ width:44, height:44, borderRadius:10, background:selected_!.color, display:"flex", alignItems:"center", justifyContent:"center", color:"#fff" }}>{selected_!.icon}</div>
                <div>
                  <div style={{ fontFamily:F, fontWeight:700, fontSize:15, color:"var(--foreground)" }}>{selected_!.label} Portal</div>
                  <div style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>Sign in to continue</div>
                </div>
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
                <div>
                  <label style={lbl}>{selected_!.nameLabel}</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder={selected === "doctor" ? "Dr. Sarah Chen" : selected === "patient" ? "Maria Garcia" : "Admin User"} style={inp}/>
                </div>
                {selected_!.showCode && (
                  <div>
                    <label style={lbl}>Access Code <span style={{ fontSize:11, color:"var(--muted-foreground)", fontWeight:400 }}>(from your care packet QR)</span></label>
                    <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. PKT-0041" style={inp}/>
                  </div>
                )}
                <div>
                  <label style={lbl}>Password</label>
                  <input type="password" defaultValue="••••••••" style={inp}/>
                </div>
                <Btn onClick={() => onLogin(selected, name || (selected === "doctor" ? "Dr. Sarah Chen" : selected === "patient" ? "Maria Garcia" : "Admin"))} style={{ width:"100%", justifyContent:"center", marginTop:6 }}>
                  Sign in to {selected_!.label} Portal <ArrowRight size={15}/>
                </Btn>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  ADMIN PORTAL
// ════════════════════════════════════════════════════════════════════════════
function AdminPortal({ onLogout, userName }: { onLogout: () => void; userName: string }) {
  const [view, setView] = useState<AdminView>("dashboard");
  const [step, setStep] = useState<AdminStep>("input");
  const [dischargeData, setDischargeData] = useState<DischargeData | null>(null);
  const [runId, setRunId] = useState("");
  const [packetId, setPacketId] = useState("");

  const nav = [
    { id:"dashboard",  label:"Dashboard",       icon:<LayoutDashboard size={16}/> },
    { id:"new-packet", label:"New Care Packet",  icon:<Plus size={16}/> },
    { id:"history",    label:"All Packets",      icon:<History size={16}/> },
    { id:"users",      label:"User Management",  icon:<Users size={16}/> },
    { id:"settings",   label:"Settings",         icon:<Settings size={16}/> },
  ];

  const handleNav = (v: string) => { setView(v as AdminView); if(v==="new-packet"){ setStep("input"); setDischargeData(null); setRunId(""); } };

  const adminSteps: { id: AdminStep; label: string }[] = [{ id:"input", label:"Patient Info" },{ id:"pipeline", label:"Generate" },{ id:"review", label:"Review" },{ id:"delivery", label:"Deliver" }];
  const stepIdx = adminSteps.findIndex((s) => s.id === step);

  const renderMain = () => {
    if (view === "dashboard") return <AdminDashboard onNew={() => handleNav("new-packet")}/>;
    if (view === "history")   return <AdminHistory/>;
    if (view === "users")     return <AdminUsers/>;
    if (view === "settings")  return <AdminSettings/>;
    if (step === "input")     return <InputForm onSubmit={async (d) => {
      try {
        const res = await api.createPacket({
          patientName: d.patientName, rawSummary: d.rawSummary, language: d.language,
          readingLevel: d.readingLevel,
          modalities: (d.modalities && d.modalities.length ? d.modalities : ["script"]),
          doctor: d.doctor, providerName: d.providerName, providerAddress: d.providerAddress,
          mrn: d.mrn, age: d.age, admissionDate: d.admissionDate, dischargeDate: d.dischargeDate,
          summaryDate: d.summaryDate, contactNumber: d.contactNumber, email: d.email,
        });
        setDischargeData(d); setPacketId(res.id); setRunId(res.runId); setStep("pipeline");
      } catch (e) { console.error(e); alert("Failed to start generation: " + e); }
    }}/>;
    if (step === "pipeline" && dischargeData) return <PipelineView data={dischargeData} packetId={packetId} runId={runId} onComplete={() => setStep("review")}/>;
    if (step === "review" && dischargeData)   return <ReviewView data={dischargeData} packetId={packetId} runId={runId} onApprove={() => setStep("delivery")} onReject={() => setStep("input")} role="admin"/>;
    if (step === "delivery")  return <DeliveryView runId={runId} packetId={packetId} onNew={() => handleNav("new-packet")}/>;
    return null;
  };

  return (
    <div style={{ display:"flex", minHeight:"100vh", background:"var(--background)" }}>
      <NavSidebar role="admin" items={nav} active={view} onNav={handleNav} onLogout={onLogout} name={userName}/>
      <div style={{ flex:1, display:"flex", flexDirection:"column", minWidth:0 }}>
        {/* Top bar */}
        <div style={{ background:"var(--optum-navy)", padding:"10px 28px", display:"flex", alignItems:"center", justifyContent:"space-between", borderBottom:"1px solid rgba(0,0,0,0.2)", flexShrink:0 }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            {view === "new-packet" && adminSteps.map((s, i) => {
              const done = i < stepIdx, active = i === stepIdx;
              return (
                <div key={s.id} style={{ display:"flex", alignItems:"center" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                    <div style={{ width:22, height:22, borderRadius:"50%", background: done ? "var(--primary)" : active ? "#fff" : "rgba(255,255,255,0.2)", color: active ? "var(--optum-navy)" : "#fff", display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:700, fontFamily:F }}>
                      {done ? "✓" : i+1}
                    </div>
                    <span style={{ fontSize:12, fontFamily:F, fontWeight: active?600:400, color: active ? "#fff" : "rgba(255,255,255,0.55)" }}>{s.label}</span>
                  </div>
                  {i < adminSteps.length-1 && <div style={{ width:28, height:1, background: i<stepIdx ? "var(--primary)" : "rgba(255,255,255,0.2)", margin:"0 8px" }}/>}
                </div>
              );
            })}
            {view !== "new-packet" && <span style={{ fontSize:14, color:"rgba(255,255,255,0.7)", fontFamily:F }}>{nav.find((n) => n.id===view)?.label}</span>}
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ width:8, height:8, borderRadius:"50%", background:"var(--primary)" }}/>
            <span style={{ fontSize:12, color:"rgba(255,255,255,0.6)", fontFamily:F }}>Genblaze + Backblaze B2</span>
          </div>
        </div>
        <div style={{ flex:1, display:"flex", overflow:"hidden" }}>{renderMain()}</div>
      </div>
    </div>
  );
}

function AdminDashboard({ onNew }: { onNew: () => void }) {
  const stats = [
    { label:"Packets Generated", value:"42", delta:"+8 this week",     bg:"var(--primary)",    icon:<FileBadge size={20}/> },
    { label:"Pending Review",    value:"3",  delta:"Action required",   bg:"var(--info)",       icon:<Eye size={20}/> },
    { label:"Avg Generation",    value:"47s", delta:"−3s vs last week", bg:"var(--optum-navy)", icon:<Zap size={20}/> },
    { label:"Approval Rate",     value:"96%", delta:"2% improvement",   bg:"var(--success)",    icon:<TrendingUp size={20}/> },
  ];
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.listPackets({ limit: 100 }).then((r) => setRows(r.items)).catch(() => {}); }, []);
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <div style={{ background:"linear-gradient(135deg, var(--optum-navy) 0%, #0d3b9e 100%)", padding:"26px 32px 22px" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
          <div>
            <p style={{ color:"rgba(255,255,255,0.6)", fontSize:11, fontFamily:F, margin:"0 0 4px", textTransform:"uppercase", letterSpacing:"0.06em" }}>Admin · AfterCare Platform</p>
            <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:22, margin:"0 0 5px" }}>System Dashboard</h1>
            <p style={{ color:"rgba(255,255,255,0.7)", fontSize:13, fontFamily:F, margin:0 }}>Monitor all care packet generation, approvals, and delivery across the system.</p>
          </div>
          <Btn onClick={onNew}><Plus size={14}/>New Care Packet</Btn>
        </div>
      </div>
      <div style={{ padding:"0 32px", marginTop:-18 }}>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14 }}>
          {stats.map((s) => (
            <div key={s.label} style={{ background:s.bg, borderRadius:"var(--radius)", padding:"15px 17px", boxShadow:"0 4px 16px rgba(0,0,0,0.14)" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:10 }}>
                <span style={{ fontSize:12, color:"rgba(255,255,255,0.8)", fontFamily:F, lineHeight:1.4 }}>{s.label}</span>
                <div style={{ color:"rgba(255,255,255,0.7)" }}>{s.icon}</div>
              </div>
              <div style={{ fontFamily:F, fontSize:28, fontWeight:700, color:"#fff", lineHeight:1, marginBottom:4 }}>{s.value}</div>
              <div style={{ fontSize:11, color:"rgba(255,255,255,0.7)", fontFamily:F }}>{s.delta}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ padding:"26px 32px" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14 }}>
          <h2 style={{ color:"var(--foreground)", fontFamily:F, margin:0, fontSize:16 }}>All Care Packets</h2>
        </div>
        <div style={{ ...card, overflow:"hidden" }}>
          <div style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 90px 1fr 110px 110px", padding:"8px 16px", background:"var(--optum-navy)" }}>
            {["ID","Patient","Diagnosis","Status","Modalities","Language","Date"].map((h) => (
              <span key={h} style={{ fontSize:11, fontWeight:600, color:"rgba(255,255,255,0.7)", fontFamily:F, textTransform:"uppercase", letterSpacing:"0.04em" }}>{h}</span>
            ))}
          </div>
          {rows.map((p, i) => (
            <div key={p.id} style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 90px 1fr 110px 110px", padding:"12px 16px", borderBottom: i<rows.length-1 ? "1px solid var(--border)" : "none", alignItems:"center" }}>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.id}</span>
              <span style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{p.patient}</span>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.diagnosis}</span>
              <StatusPill status={p.status}/>
              <div style={{ display:"flex", gap:4, flexWrap:"wrap" }}>{p.modalities.map((m) => <Tag key={m} label={m} color="blue"/>)}</div>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.language}</span>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.date}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AdminHistory() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api.listPackets({ limit: 100 }).then((r) => setRows(r.items)).catch(() => {}); }, []);
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <PageBanner color="var(--optum-navy)" title="All Packets" subtitle="Complete history of generated care packets across all clinicians."/>
      <div style={{ padding:"24px 32px" }}>
        <div style={{ ...card, overflow:"hidden" }}>
          <div style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 90px 1fr 110px 110px", padding:"8px 16px", background:"var(--muted)", borderBottom:"1px solid var(--border)" }}>
            {["ID","Patient","Diagnosis","Status","Clinician","Language","Date"].map((h) => (
              <span key={h} style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, textTransform:"uppercase", letterSpacing:"0.04em" }}>{h}</span>
            ))}
          </div>
          {rows.map((p, i) => (
            <div key={p.id} style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 90px 1fr 110px 110px", padding:"12px 16px", borderBottom: i<rows.length-1 ? "1px solid var(--border)" : "none", alignItems:"center" }}>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.id}</span>
              <span style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{p.patient}</span>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.diagnosis}</span>
              <StatusPill status={p.status}/>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.doctor || "—"}</span>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.language}</span>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.date}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AdminUsers() {
  const [clinicians, setClinicians] = useState<api.UsersResponse["clinicians"]>([]);
  const [providers, setProviders] = useState<api.UsersResponse["providers"]>([]);
  const [loading, setLoading] = useState(true);
  const load = () => {
    setLoading(true);
    api.getUsers()
      .then((r) => { setClinicians(r.clinicians || []); setProviders(r.providers || []); })
      .catch((e) => console.error(e))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <PageBanner color="var(--optum-navy)" title="User Management" subtitle="Clinicians and providers, extracted automatically from discharge summaries."
        right={<Btn size="sm" variant="outline" onClick={load}><RotateCcw size={13}/>Refresh</Btn>}/>
      <div style={{ padding:"24px 32px", display:"flex", flexDirection:"column", gap:24 }}>
        <div>
          <h3 style={{ fontSize:13, fontWeight:700, color:"var(--foreground)", fontFamily:F, margin:"0 0 10px", textTransform:"uppercase", letterSpacing:"0.04em" }}>Clinicians</h3>
          <div style={{ ...card, overflow:"hidden" }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 120px 200px 90px 90px 90px", padding:"8px 18px", background:"var(--muted)", borderBottom:"1px solid var(--border)" }}>
              {["Name","Role","Provider","Packets","Status","Actions"].map((h) => (
                <span key={h} style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, textTransform:"uppercase", letterSpacing:"0.04em" }}>{h}</span>
              ))}
            </div>
            {loading ? (
              <div style={{ padding:"22px 18px", fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>Loading…</div>
            ) : clinicians.length === 0 ? (
              <div style={{ padding:"22px 18px", fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>No clinicians yet. Create a care packet — the attending doctor is mapped here automatically.</div>
            ) : clinicians.map((u, i) => (
              <div key={u.name} style={{ display:"grid", gridTemplateColumns:"1fr 120px 200px 90px 90px 90px", padding:"13px 18px", borderBottom: i<clinicians.length-1 ? "1px solid var(--border)" : "none", alignItems:"center" }}>
                <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                  <div style={{ width:32, height:32, borderRadius:"50%", background:"var(--secondary)", display:"flex", alignItems:"center", justifyContent:"center" }}>
                    <User size={15} color="var(--secondary-foreground)"/>
                  </div>
                  <span style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{u.name}</span>
                </div>
                <Tag label={u.role} color="blue"/>
                <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{u.department || "—"}</span>
                <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{u.packets}</span>
                <Tag label="Active" color="green"/>
                <div style={{ display:"flex", gap:6 }}>
                  <Btn variant="outline" size="sm">Edit</Btn>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h3 style={{ fontSize:13, fontWeight:700, color:"var(--foreground)", fontFamily:F, margin:"0 0 10px", textTransform:"uppercase", letterSpacing:"0.04em" }}>Providers</h3>
          <div style={{ ...card, overflow:"hidden" }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1.4fr 90px", padding:"8px 18px", background:"var(--muted)", borderBottom:"1px solid var(--border)" }}>
              {["Hospital / Facility","Address","Packets"].map((h) => (
                <span key={h} style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, textTransform:"uppercase", letterSpacing:"0.04em" }}>{h}</span>
              ))}
            </div>
            {loading ? (
              <div style={{ padding:"22px 18px", fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>Loading…</div>
            ) : providers.length === 0 ? (
              <div style={{ padding:"22px 18px", fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>No providers yet. Add a hospital / address on the New Care Packet form.</div>
            ) : providers.map((p, i) => (
              <div key={p.name} style={{ display:"grid", gridTemplateColumns:"1fr 1.4fr 90px", padding:"13px 18px", borderBottom: i<providers.length-1 ? "1px solid var(--border)" : "none", alignItems:"center" }}>
                <span style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{p.name}</span>
                <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.address || "—"}</span>
                <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.packets}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function AdminSettings() {
  const sections = [
    { title:"Genblaze API",  fields:[{ k:"gk", label:"API Key", ph:"YOUR_GENBLAZE_API_KEY_HERE", type:"password" },{ k:"gp", label:"Pipeline ID", ph:"aftercare-discharge-v1" }] },
    { title:"Backblaze B2",  fields:[{ k:"bk", label:"Application Key ID", ph:"YOUR_B2_KEY_ID_HERE" },{ k:"ba", label:"Application Key", ph:"••••••••", type:"password" },{ k:"bb", label:"Bucket Name", ph:"aftercare-packets" }] },
    { title:"Defaults",      fields:[{ k:"dl", label:"Default Language", ph:"English" },{ k:"rl", label:"Default Reading Level", ph:"Grade 6 (Middle School)" }] },
  ];
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <PageBanner color="var(--optum-navy)" title="Platform Settings" subtitle="Configure API integrations, storage, and system defaults."/>
      <div style={{ padding:"24px 32px", maxWidth:620 }}>
        <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
          {sections.map((s) => (
            <div key={s.title} style={card}>
              <div style={{ background:"var(--muted)", padding:"9px 18px", borderRadius:"var(--radius) var(--radius) 0 0", borderBottom:"1px solid var(--border)" }}>
                <h3 style={{ color:"var(--foreground)", fontFamily:F, fontSize:13, fontWeight:600, margin:0 }}>{s.title}</h3>
              </div>
              <div style={{ padding:"16px 18px", display:"flex", flexDirection:"column", gap:12 }}>
                {s.fields.map((f) => (
                  <div key={f.k}>
                    <label style={lbl}>{f.label}</label>
                    <input type={(f as any).type||"text"} placeholder={f.ph} style={inp}/>
                  </div>
                ))}
              </div>
            </div>
          ))}
          <Btn style={{ width:"fit-content" }}>Save Settings</Btn>
        </div>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  SHARED: INPUT FORM, PIPELINE, REVIEW, DELIVERY
// ════════════════════════════════════════════════════════════════════════════
const MODALITY_OPTS = [
  { id:"script", label:"Plain-Language Script", always:true },
  { id:"diagrams", label:"Diagrams" },
  { id:"video", label:"Animated Video" },
  { id:"audio", label:"Narrated Audio" },
  { id:"captions", label:"Captions" },
];

function InputForm({ onSubmit }: { onSubmit: (d: DischargeData) => void }) {
  const [form, setForm] = useState<DischargeData>({ patientName:"", language:"English", readingLevel:"Grade 6 (Middle School)", rawSummary:"", doctor:"", providerName:"", providerAddress:"", mrn:"", age:"", admissionDate:"", dischargeDate:"", summaryDate:"", contactNumber:"", email:"" });
  const [modalities, setModalities] = useState<string[]>(MODALITY_OPTS.map((m) => m.id));
  const [fileName, setFileName] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [detected, setDetected] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const SAMPLE = `Patient: James Mitchell, 58M — Post-op Hip Replacement\nMRN: 55-2049-11 · Age: 58\nAdmission Date: Jul 12, 2026 · Discharge Date: Jul 18, 2026\nDischarge Summary Date: Jul 18, 2026\nContact: (555) 018-2245 · Email: james.mitchell@example.com\nHospital: Optum Orthopedic Medical Center\nAddress: 1200 Recovery Blvd, Eden Prairie, MN 55344\nMeds: Oxycodone 5mg q6h PRN, Aspirin 81mg daily x6wks, Enoxaparin 40mg SQ daily x10d\nActivity: No hip flexion >90°, walker required, no driving x6wks\nWarning: fever >101.5°F, leg swelling/redness, incision drainage\nFollow-up: Dr. Chen Ortho in 2 weeks (555-0192)`;

  const toggleModality = (id: string) => setModalities((prev) => prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]);

  // Fill only empty fields so we never clobber a value the user has edited.
  const applyFields = (p: Partial<DischargeData>) => {
    if (Object.values(p).some((v) => v)) setDetected(true);
    setForm((f) => ({
      ...f,
      patientName: f.patientName || p.patientName || "",
      mrn: f.mrn || p.mrn || "",
      age: f.age || p.age || "",
      admissionDate: f.admissionDate || p.admissionDate || "",
      dischargeDate: f.dischargeDate || p.dischargeDate || "",
      summaryDate: f.summaryDate || p.summaryDate || "",
      contactNumber: f.contactNumber || p.contactNumber || "",
      email: f.email || p.email || "",
      doctor: f.doctor || p.doctor || "",
      providerName: f.providerName || p.providerName || "",
      providerAddress: f.providerAddress || p.providerAddress || "",
    }));
  };

  // Ask the backend LLM to read the summary and segregate the fields. If the
  // request fails, fall back to the offline regex parser so the form still fills.
  const runExtract = async (text: string) => {
    if (!text || !text.trim()) return;
    setExtracting(true);
    try {
      const r = await api.extractDischarge(text);
      applyFields({
        patientName: r.patient.patientName, mrn: r.patient.patientId, age: r.patient.age,
        admissionDate: r.patient.admissionDate, dischargeDate: r.patient.dischargeDate,
        summaryDate: r.patient.summaryDate, contactNumber: r.patient.contactNumber,
        email: r.patient.email, doctor: r.provider.doctor,
        providerName: r.provider.providerName, providerAddress: r.provider.providerAddress,
      });
    } catch (e) {
      console.error(e);
      applyFields(parseDischarge(text));
    } finally {
      setExtracting(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(""); setFileLoading(true); setFileName(file.name);
    try {
      const text = await extractFileText(file);
      setForm((f) => ({ ...f, rawSummary: text }));
      await runExtract(text);
    } catch (e: any) {
      console.error(e);
      const msg = e?.message === "unsupported"
        ? "Unsupported file type. Please upload a PDF, DOCX, or JSON file."
        : e?.message === "invalid-json"
        ? "That JSON file could not be parsed. Check the file and try again."
        : e?.message === "empty"
        ? "No selectable text found in this file (a scanned PDF may need OCR)."
        : "Could not read the file. Try another file or paste the text below.";
      setFileError(msg);
      setFileName("");
    } finally {
      setFileLoading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const clearFile = () => { setFileName(""); setFileError(""); setDetected(false); setForm((f) => ({ ...f, rawSummary:"", doctor:"", providerName:"", providerAddress:"", mrn:"", age:"", admissionDate:"", dischargeDate:"", summaryDate:"", contactNumber:"", email:"" })); };

  const set = (k: keyof DischargeData) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fld = (label: string, k: keyof DischargeData, ph?: string, required?: boolean) => (
    <div>
      <label style={lbl}>{label}</label>
      <input value={(form[k] as string) || ""} onChange={set(k)} placeholder={ph} style={inp} required={required}/>
    </div>
  );
  const detectBadge = extracting
    ? <span style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:5, fontSize:11.5, color:"rgba(255,255,255,0.85)", fontFamily:F }}><motion.div animate={{ rotate:360 }} transition={{ repeat:Infinity, duration:1, ease:"linear" }} style={{ display:"flex" }}><Loader2 size={12} color="#fff"/></motion.div>Reading summary…</span>
    : detected ? <span style={{ marginLeft:"auto", display:"flex", alignItems:"center", gap:4, fontSize:11.5, color:"rgba(255,255,255,0.85)", fontFamily:F }}><Brain size={12} color="#fff"/>AI-extracted — edit if needed</span>
    : null;

  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <PageBanner color="var(--primary)" eyebrow="Step 1" title="Patient Information" subtitle="Upload a PDF, DOCX, or JSON discharge summary — or paste the text. An LLM reads it and fills in the patient and clinician details below."/>
      <div style={{ padding:"26px 32px" }}>
        <div style={{ maxWidth:720 }}>
          <form onSubmit={(e) => { e.preventDefault(); onSubmit({ ...form, modalities }); }}>
            {/* ── Source: upload + summary text ── */}
            <div style={{ marginBottom:18 }}>
              <label style={{ ...lbl, marginBottom:6 }}>Import Discharge Summary <span style={{ fontWeight:400, color:"var(--muted-foreground)" }}>(optional)</span></label>
              <input ref={fileRef} type="file" accept={ACCEPT_ATTR} onChange={(e) => handleFile(e.target.files?.[0])} style={{ display:"none" }}/>
              {!fileName ? (
                <button type="button" onClick={() => fileRef.current?.click()} style={{ width:"100%", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:8, padding:"22px 18px", borderRadius:"var(--radius)", border:"1.5px dashed var(--border)", background:"var(--muted)", cursor:"pointer", fontFamily:F, color:"var(--muted-foreground)" }}>
                  <Upload size={22} color="var(--primary)"/>
                  <span style={{ fontSize:13.5, fontWeight:600, color:"var(--foreground)" }}>Click to upload a file</span>
                  <span style={{ fontSize:12 }}>PDF, DOCX, or JSON — text is extracted and read automatically</span>
                </button>
              ) : (
                <div style={{ display:"flex", alignItems:"center", gap:10, padding:"11px 14px", borderRadius:"var(--radius)", border:"1px solid var(--border)", background:"var(--card)" }}>
                  {fileLoading ? <motion.div animate={{ rotate:360 }} transition={{ repeat:Infinity, duration:1, ease:"linear" }} style={{ display:"flex" }}><Loader2 size={16} color="var(--primary)"/></motion.div> : <FileBadge size={16} color="var(--primary)"/>}
                  <span style={{ flex:1, fontSize:13, fontFamily:F, color:"var(--foreground)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{fileName}</span>
                  <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{fileLoading ? "Reading…" : "Extracted"}</span>
                  <button type="button" onClick={clearFile} title="Remove" style={{ background:"none", border:"none", cursor:"pointer", color:"var(--muted-foreground)", display:"flex" }}><X size={15}/></button>
                </div>
              )}
              {fileError && <div style={{ marginTop:6, fontSize:12, color:"var(--destructive, #d33)", fontFamily:F }}>{fileError}</div>}
            </div>
            <div style={{ marginBottom:18 }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:5 }}>
                <label style={lbl}>Discharge Summary Text <span style={{ fontWeight:400, color:"var(--muted-foreground)" }}>— type or paste directly</span></label>
                <button type="button" onClick={() => { setForm((f) => ({ ...f, rawSummary:SAMPLE })); runExtract(SAMPLE); }} style={{ fontSize:12, color:"var(--primary)", background:"none", border:"none", cursor:"pointer", fontFamily:F, fontWeight:600, display:"flex", alignItems:"center", gap:4 }}><FileText size={12}/>Load sample</button>
              </div>
              <textarea value={form.rawSummary} onChange={(e) => setForm((f) => ({ ...f, rawSummary:e.target.value }))} onBlur={(e) => runExtract(e.target.value)} placeholder="Paste the full EHR discharge summary here, or upload a PDF / DOCX / JSON file above…" style={{ ...inp, minHeight:170, resize:"vertical" }} required/>
            </div>

            {/* ── Section 1: Patient Details ── */}
            <div style={{ ...card, marginBottom:18 }}>
              <div style={{ background:"var(--optum-navy)", padding:"10px 18px", borderRadius:"var(--radius) var(--radius) 0 0", display:"flex", alignItems:"center", gap:7 }}>
                <User size={13} color="rgba(255,255,255,0.7)"/>
                <span style={{ fontSize:13, color:"#fff", fontFamily:F, fontWeight:600 }}>Patient Details</span>
                {detectBadge}
              </div>
              <div style={{ padding:"16px 18px", display:"flex", flexDirection:"column", gap:14 }}>
                {fld("Patient Name", "patientName", "e.g. James Mitchell, 58M", true)}
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
                  {fld("Patient ID / MRN", "mrn", "e.g. 55-2049-11")}
                  {fld("Age", "age", "e.g. 58")}
                </div>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
                  {fld("Admission Date", "admissionDate", "e.g. Jul 12, 2026")}
                  {fld("Discharge Date", "dischargeDate", "e.g. Jul 18, 2026")}
                </div>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
                  {fld("Discharge Summary Date", "summaryDate", "e.g. Jul 18, 2026")}
                  {fld("Contact Number", "contactNumber", "e.g. (555) 018-2245")}
                </div>
                {fld("Patient Email", "email", "e.g. patient@example.com")}
              </div>
            </div>

            {/* ── Section 2: Clinician & Hospital ── */}
            <div style={{ ...card, marginBottom:18 }}>
              <div style={{ background:"var(--optum-navy)", padding:"10px 18px", borderRadius:"var(--radius) var(--radius) 0 0", display:"flex", alignItems:"center", gap:7 }}>
                <Shield size={13} color="rgba(255,255,255,0.7)"/>
                <span style={{ fontSize:13, color:"#fff", fontFamily:F, fontWeight:600 }}>Clinician &amp; Hospital Information</span>
              </div>
              <div style={{ padding:"16px 18px", display:"flex", flexDirection:"column", gap:14 }}>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
                  {fld("Attending Doctor", "doctor", "e.g. Dr. Chen")}
                  {fld("Provider / Hospital", "providerName", "e.g. Optum Orthopedic Medical Center")}
                </div>
                {fld("Hospital Address", "providerAddress", "e.g. 1200 Recovery Blvd, Eden Prairie, MN 55344")}
              </div>
            </div>

            {/* ── Section 3: Generation Settings ── */}
            <div style={{ ...card }}>
              <div style={{ background:"var(--optum-navy)", padding:"10px 18px", borderRadius:"var(--radius) var(--radius) 0 0", display:"flex", alignItems:"center", gap:7 }}>
                <Settings size={13} color="rgba(255,255,255,0.7)"/>
                <span style={{ fontSize:13, color:"#fff", fontFamily:F, fontWeight:600 }}>Generation Settings</span>
              </div>
              <div style={{ padding:"16px 18px" }}>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14, marginBottom:16 }}>
                  {[{ k:"language", label:"Patient Language", opts:LANGUAGES },{ k:"readingLevel", label:"Reading Level", opts:READING_LEVELS }].map(({ k, label, opts }) => (
                    <div key={k}>
                      <label style={lbl}>{label}</label>
                      <div style={{ position:"relative" }}>
                        <select value={(form as any)[k]} onChange={(e) => setForm((f) => ({ ...f, [k]:e.target.value }))} style={{ ...inp, appearance:"none", cursor:"pointer", paddingRight:34 }}>
                          {opts.map((o) => <option key={o}>{o}</option>)}
                        </select>
                        <ChevronDown size={14} style={{ position:"absolute", right:10, top:"50%", transform:"translateY(-50%)", color:"var(--muted-foreground)", pointerEvents:"none" }}/>
                      </div>
                    </div>
                  ))}
                </div>
                <label style={{ ...lbl, marginBottom:10 }}>Output Modalities</label>
                <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                  {MODALITY_OPTS.map((m) => {
                    const checked = m.always || modalities.includes(m.id);
                    return (
                      <label key={m.id} style={{ display:"flex", alignItems:"center", gap:6, padding:"5px 11px", borderRadius:"var(--radius)", border:`1px solid ${checked ? "var(--primary)" : "var(--border)"}`, background:checked ? "color-mix(in srgb, var(--primary) 8%, var(--card))" : "var(--card)", cursor:m.always?"not-allowed":"pointer", fontFamily:F, fontSize:13, color:"var(--foreground)", opacity:m.always?0.7:1 }}>
                        <input type="checkbox" checked={checked} disabled={m.always} onChange={() => toggleModality(m.id)} style={{ accentColor:"var(--primary)" }}/>{m.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div style={{ marginTop:20 }}>
              <Btn type="submit">Generate Care Packet <ArrowRight size={15}/></Btn>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function PipelineView({ data, packetId, runId, onComplete }: { data: DischargeData; packetId: string; runId: string; onComplete: (id: string) => void }) {
  const [statuses, setStatuses] = useState(PIPELINE_STEPS.map(() => "waiting" as "waiting"|"running"|"done"|"error"));
  const [logs, setLogs] = useState<string[]>([]);
  const done = statuses.filter((s) => s==="done").length;
  const pct = (done/PIPELINE_STEPS.length)*100;

  useEffect(() => {
    const log = (m: string) => { const ts = new Date().toISOString().slice(11,23); setLogs((l) => [...l, `[${ts}] ${m}`]); };
    log(`Pipeline started — run_id: ${runId} | Lang: ${data.language}`);
    if (!packetId) return;
    let finished = false;
    const finish = () => { if (finished) return; finished = true; onComplete(runId); };
    const stop = api.streamPacket(packetId, {
      onStep: (s: any) => {
        const idx = PIPELINE_STEPS.findIndex((p) => p.id === s.id);
        if (idx < 0) return;
        setStatuses((st) => { const n = [...st]; n[idx] = s.status === "ok" ? "done" : "error"; return n; });
        log(`[${idx + 1}/${PIPELINE_STEPS.length}] ${PIPELINE_STEPS[idx].label} — ${s.model}`);
        if (s.out) log(`✓ ${s.out}`);
      },
      onDone: () => { log(`Complete — stored to Backblaze B2`); log(`B2 confirmed | Object Lock: 7yr HIPAA`); finish(); },
      onError: (e: any) => { log(`Error: ${e?.message || e}`); },
    });
    // Safety net: if the SSE stream ever misses the completion event (e.g. the
    // fast mock pipeline finished before the stream connected), poll the packet
    // status and advance once it is ready so the UI never hangs on this step.
    const poll = setInterval(async () => {
      if (finished) return;
      try {
        const p = await api.getPacket(packetId);
        if (p && ["review", "approved", "error", "rejected"].includes(p.status)) {
          log(`Pipeline complete (status: ${p.status})`);
          finish();
        }
      } catch { /* ignore transient errors */ }
    }, 2000);
    return () => { finished = true; clearInterval(poll); stop(); };
  }, [packetId]);

  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <div style={{ background:"var(--primary)", padding:"18px 32px" }}>
        <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:8 }}>
          <p style={{ color:"rgba(255,255,255,0.8)", fontSize:11, fontFamily:F, margin:0, textTransform:"uppercase", letterSpacing:"0.06em" }}>Step 2 · Genblaze Pipeline</p>
          <span style={{ background:"rgba(255,255,255,0.2)", borderRadius:20, padding:"2px 9px", fontSize:12, color:"#fff", fontFamily:F, fontWeight:600 }}>{done}/{PIPELINE_STEPS.length} steps</span>
        </div>
        <div style={{ background:"rgba(255,255,255,0.25)", borderRadius:99, height:5, overflow:"hidden" }}>
          <motion.div animate={{ width:`${pct}%` }} transition={{ duration:0.5 }} style={{ height:"100%", background:"#fff", borderRadius:99 }}/>
        </div>
        <div style={{ display:"flex", justifyContent:"space-between", marginTop:4 }}>
          <span style={{ fontSize:11, color:"rgba(255,255,255,0.8)", fontFamily:F }}>{pct===100?"All steps complete — uploading…":"Multi-model pipeline with fallback chains"}</span>
          <span style={{ fontSize:11, color:"rgba(255,255,255,0.65)", fontFamily:F }}>{runId}</span>
        </div>
      </div>
      <div style={{ padding:"22px 32px" }}>
        <div style={{ maxWidth:760 }}>
          <div style={{ display:"flex", flexDirection:"column", gap:10, marginBottom:22 }}>
            {PIPELINE_STEPS.map((step, i) => {
              const status = statuses[i]; const isR = status==="running"; const isD = status==="done";
              return (
                <motion.div key={step.id} animate={{ opacity: status==="waiting" ? 0.4 : 1 }}
                  style={{ ...card, padding:"12px 16px", display:"flex", alignItems:"flex-start", gap:12, border:`1px solid ${isR?step.color:"var(--border)"}`, boxShadow: isR?`0 0 0 3px ${step.color}20`:"none", transition:"border-color 0.2s" }}>
                  <div style={{ width:38, height:38, borderRadius:"var(--radius)", background: isD||isR ? step.color : "var(--muted)", display:"flex", alignItems:"center", justifyContent:"center", color: isD||isR?"#fff":"var(--muted-foreground)", flexShrink:0 }}>{step.icon}</div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", justifyContent:"space-between", marginBottom:2 }}>
                      <span style={{ fontFamily:F, fontSize:13, fontWeight:600, color:"var(--foreground)" }}>{step.label}</span>
                      {isR && <motion.div animate={{ rotate:360 }} transition={{ repeat:Infinity, duration:1, ease:"linear" }}><Loader2 size={14} color={step.color}/></motion.div>}
                      {isD && <CheckCircle2 size={14} color="var(--success)"/>}
                    </div>
                    <p style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F, margin:"0 0 4px" }}>{isD ? step.out : step.desc}</p>
                    <div style={{ display:"flex", gap:10 }}>
                      <span style={{ fontSize:11, color:"var(--muted-foreground)", fontFamily:F }}>Primary: <strong style={{ color:"var(--foreground)" }}>{step.model}</strong></span>
                      <span style={{ fontSize:11, color:"var(--muted-foreground)", fontFamily:F }}>Fallback: {step.fallback}</span>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
          <div style={{ ...card, overflow:"hidden" }}>
            <div style={{ background:"var(--optum-navy)", padding:"7px 14px", display:"flex", alignItems:"center", gap:6 }}>
              <Zap size={12} color="var(--primary)"/><span style={{ fontSize:12, color:"#fff", fontFamily:F, fontWeight:600 }}>Pipeline Log</span>
            </div>
            <div style={{ background:"#0D1117", padding:"12px 15px", maxHeight:180, overflowY:"auto", fontFamily:"'Courier New',monospace", fontSize:12, lineHeight:1.7 }}>
              {logs.map((l,i) => <div key={i} style={{ color: l.includes("✓")?"#4ADE80":l.includes("B2")?"#93C5FD":"#E2E8F0" }}>{l}</div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AssetPreview({ asset, onClose }: { asset: any; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const isText = asset.type === "script" || asset.type === "captions";
  useEffect(() => {
    if (!isText || !asset.url) return;
    let alive = true;
    fetch(asset.url).then((r) => r.text()).then((t) => { if (alive) setText(t); }).catch(() => { if (alive) setErr(true); });
    return () => { alive = false; };
  }, [asset.url, isText]);
  return (
    <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.55)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:24 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ ...card, width:"min(760px, 94vw)", maxHeight:"88vh", overflow:"hidden", display:"flex", flexDirection:"column" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 18px", borderBottom:"1px solid var(--border)", background:"var(--muted)" }}>
          <span style={{ fontSize:14, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{asset.label}</span>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <a href={asset.url} target="_blank" rel="noreferrer" style={{ display:"flex" }}><Btn size="sm" variant="ghost"><ExternalLink size={13}/>Open</Btn></a>
            <button onClick={onClose} title="Close" style={{ background:"none", border:"none", cursor:"pointer", color:"var(--muted-foreground)", display:"flex" }}><X size={18}/></button>
          </div>
        </div>
        <div style={{ padding:18, overflow:"auto", background:"var(--card)" }}>
          {!asset.url ? (
            <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>Preview is not available for this sample item.</div>
          ) : asset.type === "diagrams" ? (
            <img src={asset.url} alt={asset.label} style={{ maxWidth:"100%", borderRadius:"var(--radius)", display:"block", margin:"0 auto", background:"var(--muted)" }}/>
          ) : asset.type === "video" ? (
            <video src={asset.url} controls style={{ width:"100%", borderRadius:"var(--radius)", background:"#000" }}/>
          ) : asset.type === "audio" ? (
            <audio src={asset.url} controls style={{ width:"100%" }}/>
          ) : err ? (
            <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>Could not load preview. Use “Open” to view the file directly.</div>
          ) : text === null ? (
            <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>Loading…</div>
          ) : (
            <pre style={{ fontFamily:F, fontSize:13, color:"var(--foreground)", whiteSpace:"pre-wrap", lineHeight:1.7, margin:0 }}>{text}</pre>
          )}
        </div>
      </div>
    </div>
  );
}

function ReviewView({ data, packetId, runId, onApprove, onReject, role }: { data: DischargeData; packetId?: string; runId: string; onApprove: () => void; onReject: () => void; role?: string }) {
  const [tab, setTab] = useState<"script"|"assets"|"manifest">("script");
  const [approving, setApproving] = useState(false);
  const [packet, setPacket] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  useEffect(() => { if (packetId) api.getPacket(packetId).then(setPacket).catch(() => {}); }, [packetId]);
  const iconFor: Record<string, React.ReactNode> = { script:<FileText size={14}/>, diagrams:<Image size={14}/>, video:<Play size={14}/>, audio:<Headphones size={14}/>, captions:<Eye size={14}/> };
  const sha = packet?.manifest?.sha256 || "a3f9c21e84b076d5f2e190c83a5b12e7d4f8c63b91a0e57f2c4d8b3e6f1a9c0d2";
  const assets = (packet?.assets?.length
    ? packet.assets.filter((a: any) => a.status !== "skipped").map((a: any) => ({ label: a.label, icon: iconFor[a.type] || <FileText size={14}/>, size: a.sizeLabel || "", url: a.url || "", type: a.type }))
    : [
        { label:"Plain-Language Script",       icon:<FileText size={14}/>,   size:"2.1 KB",  url:"", type:"script" },
        { label:"Instructional Diagrams (×6)", icon:<Image size={14}/>,      size:"4.8 MB",  url:"", type:"diagrams" },
        { label:"Animated Video (64s)",        icon:<Play size={14}/>,       size:"18.4 MB", url:"", type:"video" },
        { label:"Narrated Audio (73s)",        icon:<Headphones size={14}/>, size:"3.2 MB",  url:"", type:"audio" },
        { label:"Captions & Alt-Text",         icon:<Eye size={14}/>,        size:"28 KB",   url:"", type:"captions" },
      ]);
  const bannerColor = role === "doctor" ? "var(--info)" : "var(--optum-navy)";
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <div style={{ background:bannerColor, padding:"18px 32px", display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
        <div>
          <p style={{ color:"rgba(255,255,255,0.7)", fontSize:11, fontFamily:F, margin:"0 0 3px", textTransform:"uppercase", letterSpacing:"0.06em" }}>
            {role==="doctor" ? "Clinician Review" : "Step 3 · Review & Approve"}
          </p>
          <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:20, margin:0 }}>Review Generated Content</h1>
          <p style={{ color:"rgba(255,255,255,0.8)", fontSize:13, fontFamily:F, margin:"4px 0 0" }}>Verify the generated content before releasing to the patient.</p>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(255,255,255,0.12)", borderRadius:"var(--radius)", padding:"5px 11px", border:"1px solid rgba(255,255,255,0.2)", flexShrink:0 }}>
          <Shield size={12} color="#fff"/><span style={{ fontSize:12, color:"#fff", fontFamily:F, fontWeight:600 }}>Awaiting Approval</span>
        </div>
      </div>
      <div style={{ padding:"22px 32px" }}>
        <div style={{ maxWidth:780 }}>
          <div style={{ ...card, padding:"11px 17px", display:"flex", gap:24, marginBottom:18, borderLeft:"4px solid var(--primary)" }}>
            {[["Patient", data.patientName||"James Mitchell, 58M"],["Language",data.language],["Reading Level",data.readingLevel],["Run ID",runId]].map(([l,v]) => (
              <div key={l}>
                <div style={{ fontSize:11, color:"var(--muted-foreground)", fontFamily:F, marginBottom:2, textTransform:"uppercase", letterSpacing:"0.04em" }}>{l}</div>
                <div style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{v}</div>
              </div>
            ))}
          </div>
          <div style={{ display:"flex", borderBottom:"2px solid var(--border)", marginBottom:16 }}>
            {(["script","assets","manifest"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} style={{ padding:"8px 16px", border:"none", borderBottom: tab===t?"2px solid var(--primary)":"2px solid transparent", marginBottom:"-2px", background:"transparent", color: tab===t?"var(--primary)":"var(--muted-foreground)", fontFamily:F, fontSize:13, fontWeight: tab===t?600:400, cursor:"pointer" }}>
                {t==="script"?"Script Preview":t==="assets"?"Generated Assets":"Provenance Manifest"}
              </button>
            ))}
          </div>
          {tab==="script" && <div style={{ ...card, padding:"16px 20px", marginBottom:20, maxHeight:360, overflowY:"auto" }}><pre style={{ fontFamily:F, fontSize:13, color:"var(--foreground)", whiteSpace:"pre-wrap", lineHeight:1.7, margin:0 }}>{packet?.scriptText || SAMPLE_SCRIPT}</pre></div>}
          {tab==="assets" && (
            <div style={{ display:"flex", flexDirection:"column", gap:9, marginBottom:20 }}>
              {assets.map((a) => (
                <div key={a.label} style={{ ...card, padding:"12px 16px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                    <div style={{ width:34, height:34, borderRadius:"var(--radius)", background:"var(--muted)", display:"flex", alignItems:"center", justifyContent:"center", color:"var(--muted-foreground)" }}>{a.icon}</div>
                    <div><div style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{a.label}</div><div style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{a.size}</div></div>
                  </div>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ display:"flex", alignItems:"center", gap:4, fontSize:12, color:"var(--success)", fontFamily:F, fontWeight:600 }}><CheckCircle size={13} color="var(--success)"/>Ready</span>
                    <Btn size="sm" variant="outline" disabled={!a.url} onClick={() => setPreview(a)}><Eye size={13}/>View</Btn>
                    {a.url && <a href={a.url} download style={{ display:"flex" }}><Btn size="sm" variant="ghost"><Download size={13}/></Btn></a>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {tab==="manifest" && (
            <div style={{ marginBottom:20 }}>
              <div style={{ background:"#0D1117", borderRadius:"var(--radius)", padding:"13px 16px", maxHeight:300, overflowY:"auto", fontFamily:"'Courier New',monospace", fontSize:12, lineHeight:1.8 }}>
                {(packet?.manifest
                  ? JSON.stringify({ run_id: packet.manifest.run_id, sha256: packet.manifest.sha256, b2_bucket: packet.manifest.b2_bucket, b2_key: packet.manifest.b2_key, object_lock: packet.manifest.object_lock, lock_ttl_years: packet.manifest.lock_ttl_years, genblaze_verified: packet.manifest.genblaze_verified, clinician_approval: packet.manifest.clinician_approval }, null, 2).split("\n")
                  : [`{`, `  "run_id": "${runId}",`, `  "sha256": "${sha}",`, `  "b2_bucket": "aftercare-packets",`, `  "object_lock": true,`, `  "lock_ttl_years": 7,`, `  "clinician_approval": null`, `}`]
                ).map((l,i) => <div key={i} style={{ color: l.includes("sha256")||l.includes("run_id")?"#93C5FD":"#E2E8F0" }}>{l}</div>)}
              </div>
              <div style={{ marginTop:8, padding:"8px 12px", background:"var(--success-bg)", borderRadius:"var(--radius)", border:"1px solid var(--success-border)", display:"flex", alignItems:"center", gap:7 }}>
                <Shield size={12} color="var(--success)"/><span style={{ fontSize:12, color:"var(--success)", fontFamily:F }}>SHA-256 verified · Object Lock · 7yr HIPAA</span>
              </div>
            </div>
          )}
          <div style={{ display:"flex", gap:10, flexWrap:"wrap" }}>
            <Btn onClick={async () => { setApproving(true); try { if (packetId) await api.approvePacket(packetId); } catch (e) { console.error(e); } setApproving(false); onApprove(); }} disabled={approving}>
              <ThumbsUp size={14}/>{approving?"Recording…":"Approve & Release to Patient"}
            </Btn>
            <Btn variant="danger" onClick={async () => { try { if (packetId) await api.rejectPacket(packetId); } catch (e) { console.error(e); } onReject(); }}><XCircle size={14}/>Reject</Btn>
            <Btn variant="ghost" onClick={onReject}><RotateCcw size={14}/>Regenerate</Btn>
          </div>
        </div>
      </div>
      {preview && <AssetPreview asset={preview} onClose={() => setPreview(null)}/>}
    </div>
  );
}

function DeliveryView({ runId, packetId, onNew }: { runId: string; packetId?: string; onNew: () => void }) {
  const [copied, setCopied] = useState(false);
  const [packet, setPacket] = useState<any>(null);
  useEffect(() => { if (packetId) api.getPacket(packetId).then(setPacket).catch(() => {}); }, [packetId]);
  const url = packet?.patientUrl || `${(import.meta as any).env?.VITE_API_BASE_URL || "http://localhost:3001"}/p/${runId}`;
  const bucket = packet?.b2Bucket || "aftercare-packets";
  const key = packet?.b2Key || `${runId}/packet.zip`;
  const locked = packet?.manifest?.object_lock ?? false;
  const lockYears = packet?.manifest?.lock_ttl_years ?? 7;
  const lockLabel = locked ? `COMPLIANCE · ${lockYears}yr` : "Local storage (dev)";
  const storedDesc = locked
    ? `Stored in Backblaze B2 with Object Lock · HIPAA retention ${lockYears} years · Tamper-evident manifest`
    : "Stored locally (dev mode) · Tamper-evident SHA-256 manifest · set B2 credentials for Object Lock";
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <div style={{ background:"var(--success)", padding:"18px 32px", display:"flex", gap:12 }}>
        <CheckCircle2 size={22} color="#fff" style={{ flexShrink:0, marginTop:2 }}/>
        <div>
          <p style={{ color:"rgba(255,255,255,0.85)", fontSize:11, fontFamily:F, margin:"0 0 2px", textTransform:"uppercase", letterSpacing:"0.06em" }}>Step 4 — Complete</p>
          <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:20, margin:"0 0 3px" }}>Care Packet Approved & Secured</h1>
          <p style={{ color:"rgba(255,255,255,0.9)", fontSize:13, fontFamily:F, margin:0 }}>{storedDesc}</p>
        </div>
      </div>
      <div style={{ padding:"24px 32px" }}>
        <div style={{ maxWidth:700 }}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16, marginBottom:20 }}>
            <div style={{ ...card, padding:"18px", display:"flex", flexDirection:"column", alignItems:"center", gap:12 }}>
              <div style={{ width:136, height:136, background:"var(--muted)", borderRadius:"var(--radius)", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:6 }}>
                <QrCode size={56} color="var(--foreground)"/><span style={{ fontSize:10, color:"var(--muted-foreground)", fontFamily:F }}>QR Code Preview</span>
              </div>
              <div style={{ textAlign:"center" }}><div style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>Patient QR Code</div><div style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>Print or show at bedside</div></div>
              <Btn variant="ghost" style={{ width:"100%", justifyContent:"center", fontSize:13 }}><Download size={13}/>Download QR</Btn>
            </div>
            <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
              <div style={{ ...card, padding:"13px 15px" }}>
                <div style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, marginBottom:7, textTransform:"uppercase", letterSpacing:"0.05em" }}>Patient Link</div>
                <div style={{ display:"flex", alignItems:"center", gap:7, background:"var(--input-background)", border:"1px solid var(--border)", borderRadius:"var(--radius-md)", padding:"6px 10px" }}>
                  <span style={{ flex:1, fontSize:11, fontFamily:"'Courier New',monospace", color:"var(--foreground)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{url}</span>
                  <button onClick={() => { navigator.clipboard.writeText(url).catch(()=>{}); setCopied(true); setTimeout(()=>setCopied(false),2000); }} style={{ background:"none", border:"none", cursor:"pointer", color: copied?"var(--success)":"var(--muted-foreground)", padding:2, display:"flex" }}>
                    {copied?<CheckCircle2 size={13}/>:<ClipboardCopy size={13}/>}
                  </button>
                </div>
              </div>
              <div style={{ ...card, padding:"13px 15px" }}>
                <div style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, marginBottom:7, textTransform:"uppercase", letterSpacing:"0.05em" }}>{locked ? "B2 Storage" : "Storage"}</div>
                {[["Bucket",bucket],["Key",key],["Lock",lockLabel]].map(([l,v]) => (
                  <div key={l} style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                    <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{l}</span>
                    <span style={{ fontSize:12, color:"var(--foreground)", fontFamily:"'Courier New',monospace" }}>{v}</span>
                  </div>
                ))}
              </div>
              <div style={{ ...card, padding:"13px 15px" }}>
                <div style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, marginBottom:9, textTransform:"uppercase", letterSpacing:"0.05em" }}>Deliver to Patient</div>
                {[{label:"Send SMS",icon:<Smartphone size={13}/>},{label:"Post to Portal",icon:<ExternalLink size={13}/>},{label:"Download PDF",icon:<Download size={13}/>}].map((ch) => (
                  <button key={ch.label} style={{ width:"100%", display:"flex", alignItems:"center", gap:8, padding:"7px 0", background:"none", border:"none", borderBottom:"1px solid var(--border)", cursor:"pointer", fontFamily:F, fontSize:13, color:"var(--foreground)", marginBottom:4 }}>
                    <span style={{ color:"var(--primary)" }}>{ch.icon}</span>{ch.label}<ChevronRight size={13} style={{ marginLeft:"auto", color:"var(--muted-foreground)" }}/>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <Btn onClick={onNew}>Create Another Packet</Btn>
        </div>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  DOCTOR PORTAL
// ════════════════════════════════════════════════════════════════════════════
function DoctorPortal({ onLogout, userName }: { onLogout: () => void; userName: string }) {
  const [view, setView] = useState<DoctorView>("dashboard");
  const [selectedPacket, setSelectedPacket] = useState<typeof MOCK_PACKETS[0] | null>(null);
  const [packets, setPackets] = useState<any[]>([]);
  const refresh = () => api.listPackets({ limit: 100 }).then((r) => setPackets(r.items)).catch(() => {});
  useEffect(() => { refresh(); }, []);
  const pendingCount = packets.filter((p) => p.status==="review").length;

  const nav = [
    { id:"dashboard", label:"My Dashboard",    icon:<LayoutDashboard size={16}/>, badge: pendingCount > 0 ? pendingCount : undefined },
    { id:"review",    label:"Pending Review",  icon:<Eye size={16}/>, badge: pendingCount > 0 ? pendingCount : undefined },
    { id:"history",   label:"Reviewed",        icon:<History size={16}/> },
  ];

  const handleApprove = () => { refresh(); if (selectedPacket) { setSelectedPacket(null); setView("dashboard"); } };
  const handleReject  = () => { refresh(); if (selectedPacket) { setSelectedPacket(null); setView("dashboard"); } };

  const renderMain = () => {
    if (selectedPacket) {
      return (
        <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ background:"var(--card)", borderBottom:"1px solid var(--border)", padding:"10px 24px", display:"flex", alignItems:"center", gap:10, flexShrink:0 }}>
            <button onClick={() => setSelectedPacket(null)} style={{ display:"flex", alignItems:"center", gap:6, background:"none", border:"none", cursor:"pointer", color:"var(--muted-foreground)", fontFamily:F, fontSize:13 }}>
              <ArrowLeft size={14}/>Back to queue
            </button>
            <div style={{ width:1, height:16, background:"var(--border)" }}/>
            <span style={{ fontFamily:F, fontSize:13, fontWeight:600, color:"var(--foreground)" }}>{selectedPacket.id} · {selectedPacket.patient}</span>
            <StatusPill status={selectedPacket.status}/>
          </div>
          <div style={{ flex:1, overflow:"hidden", display:"flex" }}>
            <ReviewView data={{ patientName:selectedPacket.patient, language:selectedPacket.language, readingLevel:"Grade 6 (Middle School)", rawSummary:"" }} packetId={(selectedPacket as any).id} runId={selectedPacket.runId} onApprove={handleApprove} onReject={handleReject} role="doctor"/>
          </div>
        </div>
      );
    }

    if (view === "dashboard") return <DoctorDashboard packets={packets} onReview={(p) => { setSelectedPacket(p); }} userName={userName}/>;
    if (view === "review")    return <DoctorQueue packets={packets.filter((p)=>p.status==="review")} onOpen={(p) => setSelectedPacket(p)}/>;
    if (view === "history")   return <DoctorHistory packets={packets.filter((p)=>p.status!=="review")}/>;
    return null;
  };

  return (
    <div style={{ display:"flex", minHeight:"100vh", background:"var(--background)" }}>
      <NavSidebar role="doctor" items={nav} active={selectedPacket ? "review" : view} onNav={(v) => { setSelectedPacket(null); setView(v as DoctorView); }} onLogout={onLogout} name={userName}/>
      <div style={{ flex:1, display:"flex", flexDirection:"column", minWidth:0 }}>
        <div style={{ background:"var(--info)", padding:"10px 28px", display:"flex", alignItems:"center", justifyContent:"space-between", flexShrink:0 }}>
          <span style={{ fontSize:14, color:"rgba(255,255,255,0.85)", fontFamily:F, fontWeight:500 }}>Clinician Portal</span>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            {pendingCount > 0 && <div style={{ display:"flex", alignItems:"center", gap:6, background:"rgba(255,255,255,0.15)", borderRadius:"var(--radius)", padding:"4px 10px" }}>
              <Bell size={13} color="#fff"/><span style={{ fontSize:12, color:"#fff", fontFamily:F, fontWeight:600 }}>{pendingCount} packets awaiting review</span>
            </div>}
          </div>
        </div>
        <div style={{ flex:1, display:"flex", overflow:"hidden" }}>{renderMain()}</div>
      </div>
    </div>
  );
}

function DoctorDashboard({ packets, onReview, userName }: { packets: typeof MOCK_PACKETS; onReview: (p: typeof MOCK_PACKETS[0]) => void; userName: string }) {
  const pending   = packets.filter((p) => p.status==="review");
  const approved  = packets.filter((p) => p.status==="approved");

  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <div style={{ background:"linear-gradient(135deg, var(--info) 0%, #0a3fc4 100%)", padding:"26px 32px 22px" }}>
        <p style={{ color:"rgba(255,255,255,0.65)", fontSize:11, fontFamily:F, margin:"0 0 4px", textTransform:"uppercase", letterSpacing:"0.06em" }}>Clinician Portal</p>
        <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:22, margin:"0 0 5px" }}>Good morning, {userName}</h1>
        <p style={{ color:"rgba(255,255,255,0.75)", fontSize:13, fontFamily:F, margin:0 }}>You have <strong style={{ color:"#fff" }}>{pending.length} packet{pending.length!==1?"s":""}</strong> awaiting your review.</p>
      </div>
      {/* Stats */}
      <div style={{ padding:"0 32px", marginTop:-18 }}>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:14 }}>
          {[
            { label:"Awaiting Review",   value:String(pending.length),   bg:"var(--primary)",    icon:<Eye size={19}/> },
            { label:"Approved This Week", value:String(approved.length), bg:"var(--success)",    icon:<ThumbsUp size={19}/> },
            { label:"Total Patients",    value:"24",                      bg:"var(--info)",       icon:<Users size={19}/> },
          ].map((s) => (
            <div key={s.label} style={{ background:s.bg, borderRadius:"var(--radius)", padding:"15px 17px", boxShadow:"0 4px 14px rgba(0,0,0,0.12)" }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:9 }}>
                <span style={{ fontSize:12, color:"rgba(255,255,255,0.8)", fontFamily:F }}>{s.label}</span>
                <div style={{ color:"rgba(255,255,255,0.7)" }}>{s.icon}</div>
              </div>
              <div style={{ fontFamily:F, fontSize:28, fontWeight:700, color:"#fff", lineHeight:1 }}>{s.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Pending queue */}
      {pending.length > 0 && (
        <div style={{ padding:"24px 32px 16px" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12 }}>
            <h2 style={{ color:"var(--foreground)", fontFamily:F, fontSize:16, margin:0 }}>Pending Review</h2>
            <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>Requires your approval before patient release</span>
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            {pending.map((p) => (
              <div key={p.id} style={{ ...card, padding:"14px 18px", display:"flex", alignItems:"center", gap:16, borderLeft:"4px solid var(--primary)" }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:4 }}>
                    <span style={{ fontSize:14, fontWeight:700, color:"var(--foreground)", fontFamily:F }}>{p.patient}</span>
                    <StatusPill status={p.status}/>
                  </div>
                  <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F, marginBottom:6 }}>{p.diagnosis} · {p.language} · {p.date}</div>
                  <div style={{ display:"flex", gap:5 }}>{p.modalities.map((m) => <Tag key={m} label={m} color="blue"/>)}</div>
                </div>
                <Btn onClick={() => onReview(p)}><Eye size={14}/>Review & Approve</Btn>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent approved */}
      <div style={{ padding:"8px 32px 28px" }}>
        <h2 style={{ color:"var(--foreground)", fontFamily:F, fontSize:16, marginBottom:12 }}>Recently Approved</h2>
        <div style={{ ...card, overflow:"hidden" }}>
          <div style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 1fr 110px", padding:"8px 16px", background:"var(--muted)", borderBottom:"1px solid var(--border)" }}>
            {["ID","Patient","Diagnosis","Modalities","Date"].map((h) => (
              <span key={h} style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, textTransform:"uppercase", letterSpacing:"0.04em" }}>{h}</span>
            ))}
          </div>
          {approved.map((p, i) => (
            <div key={p.id} style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 1fr 110px", padding:"11px 16px", borderBottom: i<approved.length-1?"1px solid var(--border)":"none", alignItems:"center" }}>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.id}</span>
              <span style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{p.patient}</span>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.diagnosis}</span>
              <div style={{ display:"flex", gap:4 }}>{p.modalities.map((m) => <Tag key={m} label={m} color="blue"/>)}</div>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.date}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DoctorQueue({ packets, onOpen }: { packets: typeof MOCK_PACKETS; onOpen: (p: typeof MOCK_PACKETS[0]) => void }) {
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <PageBanner color="var(--info)" title="Pending Review" subtitle={`${packets.length} packet${packets.length!==1?"s":""} awaiting your clinical review and approval.`}/>
      <div style={{ padding:"24px 32px" }}>
        {packets.length === 0 ? (
          <div style={{ ...card, padding:"48px", textAlign:"center" }}>
            <CheckCircle2 size={36} color="var(--success)" style={{ margin:"0 auto 12px" }}/>
            <div style={{ fontFamily:F, fontSize:15, fontWeight:600, color:"var(--foreground)", marginBottom:6 }}>All caught up!</div>
            <div style={{ fontFamily:F, fontSize:13, color:"var(--muted-foreground)" }}>No packets pending review.</div>
          </div>
        ) : (
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            {packets.map((p) => (
              <div key={p.id} style={{ ...card, padding:"16px 20px", display:"flex", alignItems:"center", gap:16, borderLeft:"4px solid var(--primary)" }}>
                <div style={{ flex:1 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:5 }}>
                    <span style={{ fontSize:15, fontWeight:700, color:"var(--foreground)", fontFamily:F }}>{p.patient}</span>
                    <Tag label={p.id} color="gray"/>
                  </div>
                  <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F, marginBottom:8 }}>{p.diagnosis} · {p.language} · {p.date}</div>
                  <div style={{ display:"flex", gap:5 }}>{p.modalities.map((m) => <Tag key={m} label={m} color="blue"/>)}</div>
                </div>
                <div style={{ display:"flex", flexDirection:"column", gap:7, alignItems:"flex-end" }}>
                  <Btn onClick={() => onOpen(p)}><Eye size={14}/>Review & Approve</Btn>
                  <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>Run: {p.runId}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function DoctorHistory({ packets }: { packets: typeof MOCK_PACKETS }) {
  return (
    <div style={{ flex:1, overflowY:"auto" }}>
      <PageBanner color="var(--info)" title="Reviewed Packets" subtitle="Packets you have previously approved or rejected."/>
      <div style={{ padding:"24px 32px" }}>
        <div style={{ ...card, overflow:"hidden" }}>
          <div style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 90px 1fr 110px", padding:"8px 16px", background:"var(--muted)", borderBottom:"1px solid var(--border)" }}>
            {["ID","Patient","Diagnosis","Status","Modalities","Date"].map((h) => <span key={h} style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, textTransform:"uppercase", letterSpacing:"0.04em" }}>{h}</span>)}
          </div>
          {packets.map((p, i) => (
            <div key={p.id} style={{ display:"grid", gridTemplateColumns:"110px 1fr 200px 90px 1fr 110px", padding:"12px 16px", borderBottom: i<packets.length-1?"1px solid var(--border)":"none", alignItems:"center" }}>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.id}</span>
              <span style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{p.patient}</span>
              <span style={{ fontSize:13, color:"var(--foreground)", fontFamily:F }}>{p.diagnosis}</span>
              <StatusPill status={p.status}/>
              <div style={{ display:"flex", gap:4 }}>{p.modalities.map((m) => <Tag key={m} label={m} color="blue"/>)}</div>
              <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>{p.date}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  PATIENT PORTAL
// ════════════════════════════════════════════════════════════════════════════
function PatientPortal({ onLogout, userName }: { onLogout: () => void; userName: string }) {
  const [view, setView] = useState<PatientView>("packets");
  const [selectedPacket, setSelectedPacket] = useState<typeof MOCK_PATIENT_PACKETS[0] | null>(null);
  const [activeAsset, setActiveAsset] = useState<string>("script");
  const [isPlaying, setIsPlaying] = useState(false);
  const [myPackets, setMyPackets] = useState<any[]>([]);
  useEffect(() => { api.listPackets({ status: "approved" }).then((r) => setMyPackets(r.items)).catch(() => {}); }, []);

  const nav = [
    { id:"packets", label:"My Care Packets", icon:<FileText size={16}/> },
  ];

  const assetIcons: Record<string, React.ReactNode> = {
    script:   <FileText size={18}/>,
    video:    <Video size={18}/>,
    audio:    <Headphones size={18}/>,
    diagrams: <Image size={18}/>,
    captions: <Eye size={18}/>,
  };
  const assetColors: Record<string, string> = { script:"var(--primary)", video:"var(--optum-navy)", audio:"var(--info)", diagrams:"var(--success)", captions:"#8B5CF6" };

  return (
    <div style={{ display:"flex", minHeight:"100vh", background:"var(--background)" }}>
      <NavSidebar role="patient" items={nav} active="packets" onNav={() => { setSelectedPacket(null); setView("packets"); }} onLogout={onLogout} name={userName}/>
      <div style={{ flex:1, display:"flex", flexDirection:"column", minWidth:0, overflow:"hidden" }}>
        {/* Patient top bar */}
        <div style={{ background:"var(--success)", padding:"10px 28px", display:"flex", alignItems:"center", justifyContent:"space-between", flexShrink:0 }}>
          <span style={{ fontSize:14, color:"rgba(255,255,255,0.85)", fontFamily:F, fontWeight:500 }}>Patient Portal</span>
          <div style={{ display:"flex", alignItems:"center", gap:7, background:"rgba(255,255,255,0.15)", borderRadius:"var(--radius)", padding:"4px 12px" }}>
            <Shield size={13} color="#fff"/>
            <span style={{ fontSize:12, color:"#fff", fontFamily:F, fontWeight:500 }}>Your data is private and secure</span>
          </div>
        </div>

        {!selectedPacket ? (
          /* Packet list */
          <div style={{ flex:1, overflowY:"auto" }}>
            <div style={{ background:"linear-gradient(135deg, var(--success) 0%, #005700 100%)", padding:"26px 32px 22px" }}>
              <p style={{ color:"rgba(255,255,255,0.7)", fontSize:11, fontFamily:F, margin:"0 0 4px", textTransform:"uppercase", letterSpacing:"0.06em" }}>Patient Portal</p>
              <h1 style={{ color:"#fff", fontFamily:F, fontWeight:700, fontSize:22, margin:"0 0 5px" }}>Hello, {userName}</h1>
              <p style={{ color:"rgba(255,255,255,0.8)", fontSize:13, fontFamily:F, margin:0 }}>Your personalized care instructions are ready. Tap a packet to view your materials.</p>
            </div>
            <div style={{ padding:"24px 32px" }}>
              <h2 style={{ color:"var(--foreground)", fontFamily:F, fontSize:16, marginBottom:16 }}>My Care Packets</h2>
              <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
                {(myPackets.length ? myPackets : MOCK_PATIENT_PACKETS).map((p: any) => (
                  <button key={p.id} onClick={() => { setSelectedPacket(p); setActiveAsset("script"); }}
                    style={{ ...card, padding:"20px 22px", textAlign:"left", cursor:"pointer", border:"2px solid var(--border)", transition:"all 0.15s", background:"var(--card)" }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor="var(--success)"; e.currentTarget.style.boxShadow="0 4px 16px rgba(0,112,0,0.12)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor="var(--border)"; e.currentTarget.style.boxShadow="none"; }}
                  >
                    <div style={{ display:"flex", alignItems:"flex-start", justifyContent:"space-between", marginBottom:10 }}>
                      <div>
                        <div style={{ fontFamily:F, fontWeight:700, fontSize:16, color:"var(--foreground)", marginBottom:4 }}>{p.diagnosis}</div>
                        <div style={{ fontSize:13, color:"var(--muted-foreground)", fontFamily:F }}>
                          {p.date} · Approved by {p.doctor}
                        </div>
                      </div>
                      <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                        <StatusPill status={p.status}/>
                        <ChevronRight size={18} color="var(--muted-foreground)"/>
                      </div>
                    </div>
                    <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                      {p.assets.map((a) => (
                        <div key={a.type} style={{ display:"flex", alignItems:"center", gap:5, padding:"4px 10px", borderRadius:20, background:"var(--muted)", fontFamily:F, fontSize:12, color:"var(--foreground)" }}>
                          <span style={{ color: assetColors[a.type] }}>{assetIcons[a.type]}</span>
                          {a.label}
                        </div>
                      ))}
                    </div>
                  </button>
                ))}
              </div>

              {/* Info box */}
              <div style={{ marginTop:24, ...card, padding:"16px 18px", borderLeft:"4px solid var(--success)", display:"flex", gap:12 }}>
                <Shield size={18} color="var(--success)" style={{ flexShrink:0, marginTop:1 }}/>
                <div>
                  <div style={{ fontFamily:F, fontSize:13, fontWeight:600, color:"var(--foreground)", marginBottom:3 }}>Your privacy is protected</div>
                  <p style={{ fontFamily:F, fontSize:12, color:"var(--muted-foreground)", margin:0, lineHeight:1.6 }}>
                    All care packets are clinician-approved before you see them. Materials are stored securely on Backblaze B2 with tamper-evident audit trails.
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Packet detail — asset viewer */
          <div style={{ flex:1, display:"flex", overflow:"hidden" }}>
            {/* Asset sidebar */}
            <div style={{ width:260, background:"var(--card)", borderRight:"1px solid var(--border)", display:"flex", flexDirection:"column", flexShrink:0 }}>
              <div style={{ background:"var(--success)", padding:"14px 16px" }}>
                <button onClick={() => setSelectedPacket(null)} style={{ display:"flex", alignItems:"center", gap:6, background:"none", border:"none", cursor:"pointer", color:"rgba(255,255,255,0.8)", fontFamily:F, fontSize:12, padding:0, marginBottom:8 }}>
                  <ArrowLeft size={13}/>Back to packets
                </button>
                <div style={{ fontSize:14, fontWeight:700, color:"#fff", fontFamily:F, lineHeight:1.3 }}>{selectedPacket.diagnosis}</div>
                <div style={{ fontSize:11, color:"rgba(255,255,255,0.7)", fontFamily:F, marginTop:3 }}>{selectedPacket.date} · {selectedPacket.doctor}</div>
              </div>
              <div style={{ flex:1, overflowY:"auto", padding:"10px 8px" }}>
                <div style={{ fontSize:11, fontWeight:600, color:"var(--muted-foreground)", fontFamily:F, padding:"4px 8px 8px", textTransform:"uppercase", letterSpacing:"0.05em" }}>Your Materials</div>
                {selectedPacket.assets.map((a) => {
                  const isActive = activeAsset === a.type;
                  return (
                    <button key={a.type} onClick={() => setActiveAsset(a.type)}
                      style={{ width:"100%", display:"flex", alignItems:"center", gap:10, padding:"10px 10px", borderRadius:"var(--radius)", border:"none", background: isActive ? "var(--accent)" : "transparent", cursor:"pointer", marginBottom:3, textAlign:"left" }}
                      onMouseEnter={(e) => { if(!isActive) e.currentTarget.style.background="var(--muted)"; }}
                      onMouseLeave={(e) => { if(!isActive) e.currentTarget.style.background="transparent"; }}
                    >
                      <div style={{ width:34, height:34, borderRadius:"var(--radius)", background: isActive ? assetColors[a.type] : "var(--muted)", display:"flex", alignItems:"center", justifyContent:"center", color: isActive ? "#fff" : "var(--muted-foreground)", flexShrink:0 }}>
                        {assetIcons[a.type]}
                      </div>
                      <div>
                        <div style={{ fontFamily:F, fontSize:13, fontWeight: isActive ? 600 : 400, color: isActive ? "var(--foreground)" : "var(--muted-foreground)" }}>{a.label}</div>
                        <div style={{ fontFamily:F, fontSize:11, color:"var(--muted-foreground)" }}>{"duration" in a ? a.duration : `${"count" in a ? a.count : ""}`}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Asset content */}
            <div style={{ flex:1, overflowY:"auto" }}>
              {activeAsset === "script" && (
                <div style={{ padding:"28px 32px" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:20 }}>
                    <div style={{ width:38, height:38, borderRadius:"var(--radius)", background:"var(--primary)", display:"flex", alignItems:"center", justifyContent:"center" }}><FileText size={18} color="#fff"/></div>
                    <div><h2 style={{ color:"var(--foreground)", fontFamily:F, margin:0, fontSize:17 }}>Care Instructions</h2><p style={{ color:"var(--muted-foreground)", fontSize:12, fontFamily:F, margin:0 }}>Plain-language script · Grade 6 reading level</p></div>
                  </div>
                  <div style={{ ...card, padding:"22px 26px", maxWidth:680 }}>
                    <pre style={{ fontFamily:F, fontSize:14, color:"var(--foreground)", whiteSpace:"pre-wrap", lineHeight:1.8, margin:0 }}>{SAMPLE_SCRIPT}</pre>
                  </div>
                </div>
              )}
              {activeAsset === "video" && (
                <div style={{ padding:"28px 32px" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:20 }}>
                    <div style={{ width:38, height:38, borderRadius:"var(--radius)", background:"var(--optum-navy)", display:"flex", alignItems:"center", justifyContent:"center" }}><Video size={18} color="#fff"/></div>
                    <div><h2 style={{ color:"var(--foreground)", fontFamily:F, margin:0, fontSize:17 }}>Animated Walkthrough</h2><p style={{ color:"var(--muted-foreground)", fontSize:12, fontFamily:F, margin:0 }}>64-second care overview video · English</p></div>
                  </div>
                  <div style={{ ...card, maxWidth:640, overflow:"hidden" }}>
                    <div style={{ background:"var(--optum-navy)", aspectRatio:"16/9", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:14 }}>
                      <div style={{ width:56, height:56, borderRadius:"50%", background:"rgba(255,255,255,0.15)", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }} onClick={() => setIsPlaying((p) => !p)}>
                        {isPlaying ? <Pause size={24} color="#fff"/> : <Play size={24} color="#fff" style={{ marginLeft:4 }}/>}
                      </div>
                      <p style={{ color:"rgba(255,255,255,0.7)", fontFamily:F, fontSize:13, margin:0 }}>{isPlaying ? "Playing…" : "Tap to play your care walkthrough"}</p>
                    </div>
                    <div style={{ padding:"12px 16px", background:"var(--card)", display:"flex", alignItems:"center", gap:10 }}>
                      <button onClick={() => setIsPlaying((p)=>!p)} style={{ width:32, height:32, borderRadius:"50%", background:"var(--primary)", border:"none", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
                        {isPlaying ? <Pause size={13} color="#fff"/> : <Play size={13} color="#fff" style={{ marginLeft:2 }}/>}
                      </button>
                      <div style={{ flex:1, height:4, background:"var(--muted)", borderRadius:99, overflow:"hidden" }}>
                        <div style={{ width: isPlaying ? "35%" : "0%", height:"100%", background:"var(--primary)", borderRadius:99, transition:"width 0.5s" }}/>
                      </div>
                      <span style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F }}>0:22 / 1:04</span>
                      <Volume2 size={15} color="var(--muted-foreground)"/>
                    </div>
                  </div>
                </div>
              )}
              {activeAsset === "audio" && (
                <div style={{ padding:"28px 32px" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:20 }}>
                    <div style={{ width:38, height:38, borderRadius:"var(--radius)", background:"var(--info)", display:"flex", alignItems:"center", justifyContent:"center" }}><Headphones size={18} color="#fff"/></div>
                    <div><h2 style={{ color:"var(--foreground)", fontFamily:F, margin:0, fontSize:17 }}>Audio Narration</h2><p style={{ color:"var(--muted-foreground)", fontSize:12, fontFamily:F, margin:0 }}>73-second narrated care instructions · Spanish</p></div>
                  </div>
                  <div style={{ ...card, padding:"24px", maxWidth:500 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:16, marginBottom:18 }}>
                      <button onClick={() => setIsPlaying((p) => !p)} style={{ width:52, height:52, borderRadius:"50%", background:"var(--info)", border:"none", display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", flexShrink:0 }}>
                        {isPlaying ? <Pause size={20} color="#fff"/> : <Play size={20} color="#fff" style={{ marginLeft:3 }}/>}
                      </button>
                      <div>
                        <div style={{ fontFamily:F, fontWeight:600, fontSize:14, color:"var(--foreground)", marginBottom:2 }}>Audio Care Instructions</div>
                        <div style={{ fontFamily:F, fontSize:12, color:"var(--muted-foreground)" }}>Spanish (Castilian) · Natural voice · 1:13</div>
                      </div>
                    </div>
                    <div style={{ height:5, background:"var(--muted)", borderRadius:99, overflow:"hidden", marginBottom:8 }}>
                      <div style={{ width: isPlaying ? "45%" : "0%", height:"100%", background:"var(--info)", borderRadius:99, transition:"width 0.8s" }}/>
                    </div>
                    <div style={{ display:"flex", justifyContent:"space-between" }}>
                      <span style={{ fontSize:11, color:"var(--muted-foreground)", fontFamily:F }}>{isPlaying ? "0:33" : "0:00"}</span>
                      <span style={{ fontSize:11, color:"var(--muted-foreground)", fontFamily:F }}>1:13</span>
                    </div>
                    <div style={{ marginTop:16, padding:"10px 12px", background:"var(--muted)", borderRadius:"var(--radius)", display:"flex", gap:8, alignItems:"flex-start" }}>
                      <Volume2 size={14} color="var(--muted-foreground)" style={{ marginTop:1 }}/>
                      <p style={{ fontSize:12, color:"var(--muted-foreground)", fontFamily:F, margin:0, lineHeight:1.5 }}>This audio is narrated in Spanish. Contact your care team if you need it in another language.</p>
                    </div>
                  </div>
                </div>
              )}
              {activeAsset === "diagrams" && (
                <div style={{ padding:"28px 32px" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:20 }}>
                    <div style={{ width:38, height:38, borderRadius:"var(--radius)", background:"var(--success)", display:"flex", alignItems:"center", justifyContent:"center" }}><Image size={18} color="#fff"/></div>
                    <div><h2 style={{ color:"var(--foreground)", fontFamily:F, margin:0, fontSize:17 }}>Visual Diagrams</h2><p style={{ color:"var(--muted-foreground)", fontSize:12, fontFamily:F, margin:0 }}>6 illustrated step-by-step guides</p></div>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:14, maxWidth:700 }}>
                    {["Medication Schedule","Wound Care","Using Your Walker","Hip Angle Guide","Warning Signs","Follow-up Timeline"].map((title, i) => (
                      <div key={title} style={{ ...card, overflow:"hidden" }}>
                        <div style={{ height:120, background:`hsl(${210+i*20},60%,${88-i*3}%)`, display:"flex", alignItems:"center", justifyContent:"center" }}>
                          <Image size={36} color={`hsl(${210+i*20},60%,${45-i*3}%)`}/>
                        </div>
                        <div style={{ padding:"10px 12px" }}>
                          <div style={{ fontSize:13, fontWeight:600, color:"var(--foreground)", fontFamily:F }}>{title}</div>
                          <div style={{ fontSize:11, color:"var(--muted-foreground)", fontFamily:F, marginTop:2 }}>Diagram {i+1} of 6</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {activeAsset === "captions" && (
                <div style={{ padding:"28px 32px" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:20 }}>
                    <div style={{ width:38, height:38, borderRadius:"var(--radius)", background:"#8B5CF6", display:"flex", alignItems:"center", justifyContent:"center" }}><Eye size={18} color="#fff"/></div>
                    <div><h2 style={{ color:"var(--foreground)", fontFamily:F, margin:0, fontSize:17 }}>Accessibility Guide</h2><p style={{ color:"var(--muted-foreground)", fontSize:12, fontFamily:F, margin:0 }}>WCAG 2.2 AA · Closed captions + image alt-text</p></div>
                  </div>
                  <div style={{ ...card, padding:"18px 22px", maxWidth:600 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:7, marginBottom:14, paddingBottom:12, borderBottom:"1px solid var(--border)" }}>
                      <CheckCircle size={15} color="var(--success)"/>
                      <span style={{ fontFamily:F, fontSize:13, fontWeight:600, color:"var(--success)" }}>WCAG 2.2 Level AA Compliant</span>
                    </div>
                    {[["Video Captions","Full closed captions in SRT format — 1:04 runtime, 38 caption blocks"],["Audio Transcript","Full text transcript of the audio narration in Spanish"],["Image Alt-Text","Descriptive alt-text for all 6 instructional diagrams"],["Reading Level","Grade 6 Flesch–Kincaid · Verified for accessibility"]].map(([l,v]) => (
                      <div key={l} style={{ display:"flex", gap:12, paddingBottom:10, marginBottom:10, borderBottom:"1px solid var(--border)" }}>
                        <CheckCircle2 size={16} color="#8B5CF6" style={{ flexShrink:0, marginTop:2 }}/>
                        <div><div style={{ fontFamily:F, fontSize:13, fontWeight:600, color:"var(--foreground)", marginBottom:2 }}>{l}</div><div style={{ fontFamily:F, fontSize:12, color:"var(--muted-foreground)", lineHeight:1.5 }}>{v}</div></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  ROOT
// ════════════════════════════════════════════════════════════════════════════
export default function App() {
  const [role, setRole] = useState<Role | null>(null);
  const [userName, setUserName] = useState("");

  const handleLogin = (r: Role, name: string) => {
    const id = (r === "patient" ? "pt-" : "u-") +
      (name || r).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    api.setAuth(r, id, name);
    setRole(r); setUserName(name);
  };
  const handleLogout = () => { setRole(null); setUserName(""); };

  if (!role) return <LoginScreen onLogin={handleLogin}/>;
  if (role === "admin")   return <AdminPortal onLogout={handleLogout} userName={userName}/>;
  if (role === "doctor")  return <DoctorPortal onLogout={handleLogout} userName={userName}/>;
  if (role === "patient") return <PatientPortal onLogout={handleLogout} userName={userName}/>;
  return null;
}
