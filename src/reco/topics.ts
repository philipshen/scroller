import { POST_TYPES } from './features.ts';
/** Starter topics for the cold start. Each maps to title words the model knows. */
export const TOPICS: { label: string; words: string[] }[] = [
  { label: 'AI & LLMs', words: ['ai', 'llm', 'gpt', 'model', 'claude', 'openai', 'agent', 'neural'] },
  { label: 'Programming languages', words: ['rust', 'python', 'go', 'typescript', 'compiler', 'haskell', 'zig'] },
  { label: 'Startups', words: ['startup', 'founder', 'yc', 'funding', 'saas', 'revenue'] },
  { label: 'Science', words: ['physics', 'research', 'study', 'scientist', 'quantum', 'math'] },
  { label: 'Security', words: ['security', 'vulnerability', 'exploit', 'cve', 'malware', 'hack'] },
  { label: 'Hardware', words: ['chip', 'cpu', 'gpu', 'hardware', 'risc', 'fpga', 'arm'] },
  { label: 'Web dev', words: ['css', 'javascript', 'react', 'browser', 'html', 'web'] },
  { label: 'Databases', words: ['database', 'postgres', 'sqlite', 'sql', 'query'] },
  { label: 'Linux & OSS', words: ['linux', 'kernel', 'open', 'source', 'gnu', 'debian'] },
  { label: 'Space', words: ['space', 'nasa', 'spacex', 'rocket', 'mars', 'orbit'] },
  { label: 'Biology & health', words: ['cancer', 'brain', 'gene', 'health', 'cell', 'drug'] },
  { label: 'Economics', words: ['economy', 'inflation', 'market', 'tax', 'bank', 'price'] },
  { label: 'Privacy & policy', words: ['privacy', 'surveillance', 'law', 'court', 'regulation', 'eu'] },
  { label: 'Apple', words: ['apple', 'iphone', 'macos', 'ios', 'mac'] },
  { label: 'Games', words: ['game', 'gaming', 'nintendo', 'steam', 'emulator'] },
  { label: 'Design', words: ['design', 'typography', 'font', 'ui', 'ux'] },
  { label: 'History', words: ['history', 'ancient', 'century', 'war', 'archive'] },
];

/** The features a topic (or a post type, see POST_TYPES) boost pushes up. */
export function topicFeatures(label: string): string[] {
  const type = POST_TYPES.find((p) => p.label === label);
  if (type) return [type.feature];
  const t = TOPICS.find((x) => x.label === label);
  return t ? t.words.map((w) => 'w:' + w) : [];
}
