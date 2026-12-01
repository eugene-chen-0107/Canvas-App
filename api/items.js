import { runNode } from '../lib/vercel.js';

export const config = { maxDuration: 30 };

export default function handler(req, res) {
  return runNode(req, res);
}
