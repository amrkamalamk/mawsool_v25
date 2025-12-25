
/**
 * Vercel Serverless Function: Interaction Recording Proxy
 * Path: /api/recordings/[id].js
 * 
 * Flow: 
 * 1. Authenticate with Genesys Cloud UAE (mec1.pure.cloud) using Client Credentials.
 * 2. Fetch recording metadata with internal retry logic for 'AVAILABLE' state.
 * 3. Resolve the temporary media URI for MP3 streaming.
 * 4. Stream raw bytes directly to the browser with correct headers.
 */

export default async function handler(req, res) {
  const { id } = req.query; // This is the Conversation ID
  const REGION = 'mec1.pure.cloud';
  
  const clientId = process.env.GENESYS_CLIENT_ID;
  const clientSecret = process.env.GENESYS_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    return res.status(500).json({ 
      error: 'OAuth failure', 
      message: 'GENESYS_CLIENT_ID or GENESYS_CLIENT_SECRET environment variables are not configured in Vercel.' 
    });
  }

  try {
    // 1. Fresh OAuth Token for every resolution request
    const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const authRes = await fetch(`https://login.${REGION}/oauth/token`, {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });

    if (!authRes.ok) {
      return res.status(500).json({ error: 'OAuth failure', message: 'Failed to authenticate with Genesys Cloud UAE.' });
    }
    const { access_token } = await authRes.json();

    // 2. Resolve Recording Metadata with Retry (Max 3 attempts)
    let recording = null;
    let attempts = 0;
    const maxAttempts = 3;

    while (attempts < maxAttempts) {
      const recsRes = await fetch(`https://api.${REGION}/api/v2/conversations/${id}/recordings`, {
        headers: { 'Authorization': `Bearer ${access_token}` }
      });

      if (recsRes.ok) {
        const recordings = await recsRes.json();
        const recList = Array.isArray(recordings) ? recordings : [recordings];
        // Requirement: ONLY keep AVAILABLE recordings with media
        recording = recList.find(r => r.state === 'AVAILABLE' && r.media === 'AUDIO' && r.fileState !== 'DELETED');
        
        if (recording && recording.mediaUris && Object.keys(recording.mediaUris).length > 0) {
          break; 
        }
      }
      
      attempts++;
      if (attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 1500)); // 1.5s delay
      }
    }

    if (!recording) {
      // Requirement 5: NO 500 for missing/processing. Return 200 with status.
      return res.status(200).json({ 
        status: "processing", 
        message: "Recording still processing or metadata pending",
        recordings: []
      });
    }

    // 3. Resolve Media URI (MP3 format preferred for browser playback)
    const mediaRes = await fetch(`https://api.${REGION}/api/v2/conversations/${id}/recordings/${recording.id}?format=MP3&download=true`, {
      headers: { 'Authorization': `Bearer ${access_token}` }
    });

    if (!mediaRes.ok) {
      // 202 means Genesys is currently preparing the transcoded file
      if (mediaRes.status === 202) {
        return res.status(200).json({ status: "processing", message: "Genesys is preparing the media file." });
      }
      return res.status(200).json({ status: "processing", message: "Media resolution in progress." });
    }

    const mediaData = await mediaRes.json();
    const mediaUri = mediaData.mediaUri || (mediaData.mediaUris && Object.values(mediaData.mediaUris)[0]?.uri);

    if (!mediaUri) {
      return res.status(200).json({ status: "processing", message: "Media link resolution pending." });
    }

    // Support HEAD requests for frontend verification (search verify logic)
    if (req.method === 'HEAD') {
      return res.status(200).end();
    }

    // 4. Stream Raw Audio Bytes to Client
    const audioStreamRes = await fetch(mediaUri);
    if (!audioStreamRes.ok) {
      throw new Error(`Failed to stream from source: ${audioStreamRes.status}`);
    }

    const contentType = audioStreamRes.headers.get('content-type') || 'audio/mpeg';
    const contentLength = audioStreamRes.headers.get('content-length');

    res.setHeader('Content-Type', contentType);
    if (contentLength) res.setHeader('Content-Length', contentLength);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const arrayBuffer = await audioStreamRes.arrayBuffer();
    return res.send(Buffer.from(arrayBuffer));

  } catch (error) {
    console.error('Recording Proxy Error:', error);
    return res.status(500).json({ error: 'Genesys API unreachable', message: error.message });
  }
}
