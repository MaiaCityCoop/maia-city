// I-281: a session's files go on the intent it holds without the maia mod. This script puts them
// under session-files/ in one commit on top of HEAD (A), then a second commit (B) whose tree is
// HEAD's again, and moves the current branch to B. The next push carries both: the branch's head,
// CI and the squash merge never see the files, while live reads them at A through the forge
// (artifact.from_branch). No bytes pass through the model and no credential is needed here.
//   bun scripts/session-files.ts [--images] [--transcript <file.jsonl>] [--push] [<file>...]
// --images adds every image in this session's transcript: pasted ones and tool screenshots.
// It prints the artifact.from_branch call to run through the live MCP after the push.
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { extensionOf, mediaTypeOf } from '../api/media-types';

export const DIR = 'session-files';
const PROTECTED = new Set(['main', 'next', 'live']);

export type SessionFile = { name: string; title: string; bytes: Uint8Array };
type Git = (args: string[], o?: { stdin?: Uint8Array; env?: Record<string, string> }) => string;

/** git in dir; throws with git's own words on a failure. */
export function gitIn(dir: string): Git {
	return (args, o = {}) => {
		const p = Bun.spawnSync(['git', ...args], {
			cwd: dir,
			stdin: o.stdin ?? 'ignore',
			env: { ...process.env, ...o.env }
		});
		if (p.exitCode !== 0) throw new Error(`git ${args[0]}: ${p.stderr.toString().trim()}`);
		return p.stdout.toString().trim();
	};
}

type Block = Record<string, unknown>;
const imageOf = (b: Block) => {
	const src = (b.source ?? {}) as Block;
	return b.type === 'image' && src.type === 'base64' && typeof src.data === 'string'
		? {
				data: src.data,
				mediaType: typeof src.media_type === 'string' ? src.media_type : 'image/png'
			}
		: undefined;
};

/** The content blocks of a transcript line a person's turn wrote; none for any other line. */
function userBlocks(line: string): Block[] {
	let entry: Block;
	try {
		entry = JSON.parse(line);
	} catch {
		return []; // not a JSON line: a transcript may end mid-write
	}
	const msg = (entry.message ?? {}) as Block;
	return entry.type === 'user' && Array.isArray(msg.content) ? (msg.content as Block[]) : [];
}

/**
 * Every image a Claude Code transcript (one JSON entry a line) holds, oldest first and each once:
 * a person's pasted images and the images in tool results (screenshots, image files read).
 */
export function transcriptImages(jsonl: string): SessionFile[] {
	const out: SessionFile[] = [];
	const seen = new Set<string>();
	let pasted = 0;
	let shots = 0;
	const add = (img: { data: string; mediaType: string }, pastedByPerson: boolean) => {
		if (seen.has(img.data)) return;
		seen.add(img.data);
		const n = pastedByPerson ? ++pasted : ++shots;
		const title = pastedByPerson ? `Pasted image ${n}` : `Screenshot ${n}`;
		const name = `${pastedByPerson ? 'pasted' : 'screenshot'}-${n}.${extensionOf(img.mediaType)}`;
		out.push({ name, title, bytes: new Uint8Array(Buffer.from(img.data, 'base64')) });
	};
	for (const b of jsonl.split('\n').flatMap(userBlocks)) {
		const img = imageOf(b);
		if (img) add(img, true);
		const inner = b.type === 'tool_result' && Array.isArray(b.content) ? b.content : [];
		for (const c of inner as Block[]) {
			const shot = imageOf(c);
			if (shot) add(shot, false);
		}
	}
	return out;
}

/** This session's transcript: the newest .jsonl in Claude Code's folder for the working directory. */
export function currentTranscript(cwd: string, home = homedir()): string | undefined {
	const dir = join(home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
	if (!existsSync(dir)) return undefined;
	const files = readdirSync(dir)
		.filter((f) => f.endsWith('.jsonl'))
		.map((f) => join(dir, f));
	return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}

/**
 * Commits the files under session-files/ on top of HEAD (A), then HEAD's tree again (B), and moves
 * the current branch to B. The working tree and the index are left as they are.
 */
export function commitSessionFiles(git: Git, files: SessionFile[]) {
	if (!files.length) throw new Error('no files to put on the intent');
	const branch = git(['symbolic-ref', '--short', 'HEAD']);
	if (PROTECTED.has(branch)) throw new Error(`session files never go on ${branch}`);
	const head = git(['rev-parse', 'HEAD']);
	const tree = git(['rev-parse', 'HEAD^{tree}']);
	const index = join(git(['rev-parse', '--absolute-git-dir']), 'session-files.index');
	const env = { GIT_INDEX_FILE: index };
	git(['read-tree', tree], { env });
	const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
	const paths = files.map((f, n) => {
		const path = `${DIR}/${stamp}-${n + 1}-${f.name.replace(/[^\w.-]/g, '_')}`;
		const blob = git(['hash-object', '-w', '--stdin'], { stdin: f.bytes });
		git(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], { env });
		return { path, title: f.title };
	});
	const withFiles = git(['write-tree'], { env });
	const a = git([
		'commit-tree',
		withFiles,
		'-p',
		head,
		'-m',
		'Session files for the intent (I-281)'
	]);
	const b = git(['commit-tree', tree, '-p', a, '-m', 'Session files off the branch again (I-281)']);
	rmSync(index, { force: true });
	git(['update-ref', `refs/heads/${branch}`, b, head]);
	return { branch, commit: a, head: b, files: paths };
}

function readFiles(paths: string[]): SessionFile[] {
	return paths.map((p) => ({ name: basename(p), title: basename(p), bytes: readFileSync(p) }));
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const flag = (f: string) => {
		const i = args.indexOf(f);
		return i >= 0 ? args.splice(i, 1).length > 0 : false;
	};
	const opt = (f: string) => {
		const i = args.indexOf(f);
		return i >= 0 ? args.splice(i, 2)[1] : undefined;
	};
	const images = flag('--images');
	const push = flag('--push');
	const transcript = opt('--transcript') ?? (images ? currentTranscript(process.cwd()) : undefined);
	const files = readFiles(args);
	if (images) {
		if (!transcript) throw new Error('no transcript found for this directory; pass --transcript');
		files.push(...transcriptImages(readFileSync(transcript, 'utf8')));
	}
	for (const f of files)
		if (mediaTypeOf(f.name) === 'application/octet-stream')
			console.error(`note: ${f.name} has no known type; it goes up as a plain file`);
	const git = gitIn(process.cwd());
	const out = commitSessionFiles(git, files);
	if (push) git(['push', 'origin', `${out.head}:refs/heads/${out.branch}`]);
	console.log(
		`${push ? 'Pushed' : 'Committed'} ${out.files.length} file(s) at ${out.commit} on ${out.branch}.` +
			`${push ? '' : ' Push the branch, then'} run through the live MCP:`
	);
	console.log(
		JSON.stringify({
			op: 'artifact.from_branch',
			input: { intent: '<your intent>', commit: out.commit, files: out.files }
		})
	);
}
