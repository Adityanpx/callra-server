import { env } from '../config/env';

// ─── TRANSCRIPTION ─────────────────────────────────────────────────────────
// Transcribes an audio file from a given URL or S3 key
// Currently returns empty string — wire in OpenAI Whisper or Deepgram when ready

export const transcribeAudio = async (audioUrl: string): Promise<string> => {
  if (!env.OPENAI_API_KEY) {
    console.warn('[AI] OPENAI_API_KEY not set — skipping transcription');
    return '';
  }

  try {
    // TODO: Wire in OpenAI Whisper or Deepgram
    // Example with OpenAI:
    // const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    // const response = await openai.audio.transcriptions.create({
    //   file: await fetch(audioUrl),
    //   model: 'whisper-1',
    // });
    // return response.text;

    console.log('[AI] transcribeAudio called with:', audioUrl);
    return '';
  } catch (error) {
    console.error('[AI] Transcription failed:', error);
    return '';
  }
};

// ─── CALL SUMMARY ──────────────────────────────────────────────────────────
// Generates a structured summary from a call transcription

export const generateCallSummary = async (transcription: string): Promise<string> => {
  if (!transcription || !env.OPENAI_API_KEY) return '';

  try {
    // TODO: Wire in OpenAI GPT-4o
    // Example:
    // const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
    // const response = await openai.chat.completions.create({
    //   model: 'gpt-4o',
    //   messages: [
    //     {
    //       role: 'system',
    //       content: `You are a helpful assistant that summarises phone call transcriptions.
    //         Return a concise 3-5 bullet point summary of what was discussed.
    //         Focus on key decisions, action items, and important information.
    //         Do not include filler words or pleasantries.`
    //     },
    //     { role: 'user', content: transcription }
    //   ],
    //   max_tokens: 300,
    // });
    // return response.choices[0]?.message?.content ?? '';

    console.log('[AI] generateCallSummary called');
    return '';
  } catch (error) {
    console.error('[AI] Summary generation failed:', error);
    return '';
  }
};
