import { allowAiRequest } from '../../server/apiRateLimit.js';
import { ApiServiceError, generateFlashcards, parseRequestBody } from '../../server/geminiService.js';

interface VercelReq {
  method?: string;
  body?: unknown;
  ip?: string;
  headers?: Record<string, string | string[] | undefined>;
}
interface VercelRes {
  status: (code: number) => VercelRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!allowAiRequest(req, res)) return;
  try {
    const body = parseRequestBody<Parameters<typeof generateFlashcards>[0]>(req.body);
    const result = await generateFlashcards(body);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof ApiServiceError) {
      return res.status(err.status).json({ error: err.message });
    }
    return res.status(500).json({ error: 'Failed to generate flashcards.' });
  }
}
