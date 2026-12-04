export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan. Gunakan POST.' });
  }

  const {
    prompt,
    model = 'bytedance/seedance-2-mini',
    aspectRatio = '9:16',
    userFalKey,
  } = req.body || {};

  if (!prompt || !prompt.trim()) {
    return res.status(400).json({ error: 'Naskah prompt tidak boleh kosong.' });
  }

  // 1. Jalur BYOK (Jika pengguna mengisi API Key fal.ai pribadi di Opsi B)
  if (userFalKey && userFalKey.trim().length > 10) {
    try {
      const falRes = await fetch('https://fal.run/fal-ai/wan/v2.1/text-to-video', {
        method: 'POST',
        headers: {
          Authorization: `Key ${userFalKey.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prompt: prompt.trim(), aspect_ratio: aspectRatio }),
      });
      const falData = await falRes.json();
      if (falRes.ok && falData?.video?.url) {
        const url = falData.video.url;
        return res.status(200).json({
          success: true,
          provider: 'fal.ai (BYOK)',
          videoUrl: url,
          video_url: url,
          url,
        });
      }
    } catch (err) {
      console.error('BYOK fal.ai gagal, lanjut ke Kie.ai:', err.message);
    }
  }

  // 2. Jalur Server Utama: Kie.ai (ByteDance Seedance 2.0 Mini)
  const kieKey = process.env.KIE_API_KEY;
  if (!kieKey) {
    return res.status(500).json({ error: 'KIE_API_KEY belum terpasang di Environment Variables Vercel.' });
  }

  try {
    const selectedModel = model && model.includes('/') ? model.trim() : 'bytedance/seedance-2-mini';

    const createRes = await fetch('https://api.kie.ai/api/v1/jobs/createTask', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kieKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: selectedModel,
        input: {
          prompt: prompt.trim(),
          aspect_ratio: aspectRatio,
          resolution: '480p',
          duration: 5,
          generate_audio: false,
        },
      }),
    });

    const createData = await createRes.json();
    const taskId = createData?.data?.taskId || createData?.taskId;

    if (!createRes.ok || !taskId) {
      return res.status(createRes.status || 400).json({
        error: createData?.msg || createData?.message || 'Gagal membuat tugas render di Kie.ai.',
        usedModel: selectedModel,
        detail: createData,
      });
    }

    // Polling hasil video setiap 3 detik (maksimal 51 detik)
    for (let i = 0; i < 35; i++) {
      await new Promise((r) => setTimeout(r, 3000));

      const statusRes = await fetch(
        `https://api.kie.ai/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(taskId)}`,
        {
          headers: { Authorization: `Bearer ${kieKey}` },
        }
      );
      const statusData = await statusRes.json();
      const taskInfo = statusData?.data || {};
      const state = (taskInfo.state || taskInfo.status || '').toLowerCase();

      if (state === 'success' || state === 'completed') {
        let parsedResult = {};
        try {
          parsedResult =
            typeof taskInfo.resultJson === 'string'
              ? JSON.parse(taskInfo.resultJson)
              : taskInfo.resultJson || {};
        } catch (_) {}

        const videoUrl =
          parsedResult?.resultUrls?.[0] ||
          parsedResult?.videoUrl ||
          taskInfo?.videoUrl ||
          taskInfo?.response?.resultUrls?.[0];

        if (videoUrl) {
          return res.status(200).json({
            success: true,
            provider: 'Kie.ai',
            model: selectedModel,
            videoUrl,
            video_url: videoUrl,
            url: videoUrl,
          });
        }
      }

      if (state === 'fail' || state === 'failed') {
       return res.status(504).json({
         error: 'Render Kie.ai masih dalam antrean (>105 detik). Silakan cek Logs Kie.ai atau coba ulang.',
         taskId,
       });
      }
    }

    return res.status(504).json({
      error: 'Render Kie.ai masih dalam antrean (>51 detik). Silakan coba tekan render ulang.',
    });
  } catch (err) {
    return res.status(500).json({
      error: `Terjadi gangguan koneksi ke Kie.ai: ${err.message}`,
    });
  }
}