export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak diizinkan. Gunakan POST.' });
  }

  const falKey = process.env.FAL_KEY;
  if (!falKey) {
    return res.status(500).json({ error: 'FAL_KEY belum diatur di Vercel Environment Variables.' });
  }

  try {
    const {
      prompt,
      negativePrompt,
      aspectRatio = '16:9',
      duration = '5 Detik',
      model = 'wan-2.1',
      imageUrl,
    } = req.body || {};

    if (!prompt || !prompt.trim()) {
      return res.status(400).json({ error: 'Naskah adegan (prompt) tidak boleh kosong.' });
    }

    let targetUrl = imageUrl
      ? 'https://fal.run/fal-ai/wan/v2.1/1.3b/image-to-video'
      : 'https://fal.run/fal-ai/wan/v2.1/1.3b/text-to-video';

    if (model === 'minimax-hailuo') {
      targetUrl = imageUrl
        ? 'https://fal.run/fal-ai/minimax/video-01/image-to-video'
        : 'https://fal.run/fal-ai/minimax/video-01';
    } else if (model === 'kling-1.6') {
      targetUrl = imageUrl
        ? 'https://fal.run/fal-ai/kling-video/v1.6/standard/image-to-video'
        : 'https://fal.run/fal-ai/kling-video/v1.6/standard/text-to-video';
    }

    const payload = { prompt: prompt.trim() };

    if (model === 'minimax-hailuo') {
      payload.prompt_optimizer = true;
    } else {
      if (negativePrompt) payload.negative_prompt = negativePrompt;
      payload.aspect_ratio = aspectRatio;
    }

    if (model === 'kling-1.6') {
      payload.duration = duration === '10 Detik' ? '10' : '5';
    }

    if (imageUrl) {
      payload.image_url = imageUrl;
    }

    const falRes = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        Authorization: `Key ${falKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const data = await falRes.json();
    if (!falRes.ok || !data?.video?.url) {
      return res.status(falRes.status || 502).json({
        error: data?.detail || 'Server fal.ai gagal merender video MP4.',
      });
    }

    return res.status(200).json({
      ...data,
      videoUrl: data.video.url,
      url: data.video.url,
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'Terjadi kesalahan internal pada server proxy Vercel.',
    });
  }
}