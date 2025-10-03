import "dotenv/config"
import crypto from "node:crypto"
import readline from "node:readline/promises"
import { stdin as input, stdout as output } from "node:process"
import fetch from "node-fetch"
import sgmail from "@sendgrid/mail"

const cfg = {
  sendgrid: { api_key: process.env.sendgrid_api_key || "", from: process.env.email_from || "no-reply@example.com" },
  sms: { url: process.env.unimtx_api_url || "", key: process.env.unimtx_api_key || "", sender: process.env.sms_sender || "app" },
  otp: { ttl_min: Number(process.env.otp_ttl_minutes || 10), len: Number(process.env.otp_length || 6) },
}

// genera codigo numerico
function gen_otp(len) { let c=""; while(c.length<len) c+=crypto.randomInt(0,10).toString(); return c.slice(0,len) }
// hash del codigo con sal
function hash_otp(code,salt){ return crypto.createHash("sha256").update(code+"|"+salt).digest("hex") }

// normaliza telefono a e164 gt: +502xxxxxxxx
function norm_phone(s){
  let t = s.replace(/[^\d+]/g,"")            // quita espacios y separadores
  if (t.startsWith("+")) return t            // ya viene en e164
  if (t.startsWith("502") && t.length===11) return "+"+t
  if (t.length===8) return "+502"+t
  return t
}

// email via sendgrid
async function send_email_otp(to, code){
  if(!cfg.sendgrid.api_key) throw new Error("falta sendgrid_api_key")
  sgmail.setApiKey(cfg.sendgrid.api_key)
  await sgmail.send({ to, from: cfg.sendgrid.from, subject: "tu codigo otp", text: `tu codigo de verificacion es: ${code}\nvence en ${cfg.otp.ttl_min} minutos.` })
  return "sent"
}

// sms via unimtx simple mode
async function send_sms_otp(to, code){
  if(!cfg.sms.url || !cfg.sms.key) throw new Error("falta unimtx_api_url o unimtx_api_key")
  const url = `${cfg.sms.url}&accessKeyId=${encodeURIComponent(cfg.sms.key)}`
  const payload = { to, text: `codigo otp: ${code}. valido ${cfg.otp.ttl_min} min.`, signature: cfg.sms.sender }
  const res = await fetch(url,{ method:"post", headers:{ "content-type":"application/json" }, body: JSON.stringify(payload) })
  if(!res.ok){ const b=await res.text().catch(()=> ""); throw new Error(`sms fail ${res.status}: ${b}`) }
  return "sent"
}

// cli principal
async function main(){
  const rl = readline.createInterface({ input, output })
  try{
    const channel = (await rl.question("canal (email/sms): ")).trim().toLowerCase()
    if(!["email","sms"].includes(channel)) throw new Error("canal invalido")
    let target = (await rl.question(channel==="email"?"correo: ":"telefono e164 (+502...): ")).trim()

    if(channel==="sms"){
      target = norm_phone(target)                                  // normaliza entrada
      if(!/^\+502\d{8}$/.test(target)) throw new Error("telefono invalido. usa formato +502xxxxxxxx")
    }

    const otp = gen_otp(cfg.otp.len)
    const salt = crypto.randomBytes(8).toString("hex")
    const digest = hash_otp(otp,salt)
    const expires_at = Date.now() + cfg.otp.ttl_min*60000

    if(channel==="email"){ await send_email_otp(target,otp); console.log("verificacion enviada por email.") }
    else { await send_sms_otp(target,otp); console.log("verificacion enviada por sms.") }

    const entered = (await rl.question("ingrese el codigo recibido: ")).trim()
    const ok = Date.now()<=expires_at && hash_otp(entered,salt)===digest
    console.log(ok ? "verificacion valida." : "codigo invalido o expirado.")
  }catch(e){ console.error("error:", e.message); process.exitCode=1 }
  finally{ rl.close() }
}
main()
