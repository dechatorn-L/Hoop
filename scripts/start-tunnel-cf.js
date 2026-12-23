/**
 * @fileoverview All-in-One Runner: builds the app, serves the production build, opens a Cloudflare Quick Tunnel
 * Run with: npm run tunnel:cf (or node scripts/start-tunnel-cf.js)
 */

import { build, preview } from 'vite';
import { startTunnel } from 'untun';

let cloudflareTunnel = null;

async function launchCloudflareTunnel() {
  console.log('====================================================');
  console.log('☁️  Starting Hoop Shot Counter (Production Build + Tunnel)...');
  console.log('====================================================\n');

  try {
    // 1. Publish only the built files. A dev server also serves source files and
    // must never be reachable from the internet, even if one is already running.
    await build();
    const previewServer = await preview({ preview: { host: '127.0.0.1' } });
    const targetUrl = previewServer.resolvedUrls.local[0].replace(/\/$/, '');
    console.log(`\n✅ Production build is ready on ${targetUrl}\n`);

    // 2. Start Cloudflare Tunnel pointing to the preview server
    console.log('🌐 Connecting to Cloudflare Network...');

    cloudflareTunnel = await startTunnel({
      url: targetUrl,
      verifyTLS: false, // Allows self-signed Vite basic-ssl cert
      acceptCloudflareNotice: true,
    });

    if (!cloudflareTunnel) {
      throw new Error('Could not initialize Cloudflare tunnel.');
    }

    const tunnelUrl = await cloudflareTunnel.getURL();

    console.log('\n====================================================');
    console.log('🎉 Cloudflare Tunnel Ready! (เข้าใช้งานได้จากทุกที่ทั่วโลก)');
    console.log('====================================================');
    console.log(`\n📱 Mobile HTTPS URL:`);
    console.log(`👉 \x1b[32m\x1b[1m${tunnelUrl}\x1b[0m\n`);
    console.log('💡 วิธีใช้งาน:');
    console.log('1. เปิด URL สีเขียวด้านบนในมือถือ (iOS Safari / Android Chrome)');
    console.log('2. ใช้งานได้ทั้ง 4G, 5G และ Wi-Fi (ไม่ต้องต่อวง LAN เดียวกัน)');
    console.log('3. อนุญาตการใช้งานกล้อง เพื่อเริ่มเล่นและนับแต้มได้ทันที!\n');
    console.log('====================================================');
    console.log('กด Ctrl+C เพื่อหยุดการทำงานทั้งหมด (Preview + Tunnel)\n');

    // 3. Graceful shutdown handler for Ctrl+C
    const cleanup = async () => {
      console.log('\n🛑 Shutting down Preview Server & Cloudflare Tunnel...');
      if (cloudflareTunnel) {
        try {
          await cloudflareTunnel.close();
        } catch { }
      }
      process.exit(0); // Also stops the in-process preview server
    };

    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);
  } catch (err) {
    console.error('\n❌ Error:', err.message);
    process.exit(1);
  }
}

launchCloudflareTunnel();
// node scripts/start-tunnel-cf.js
// npm run tunnel:cf