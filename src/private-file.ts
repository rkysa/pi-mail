import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

/** A JSON file only its owner can read, replaced as a whole. */
export class PrivateFile<T> {
  readonly path: string;
  readonly #parse: (value: unknown) => T;

  constructor(path: string, parse: (value: unknown) => T) {
    this.path = path;
    this.#parse = parse;
  }

  load(): T | undefined {
    try {
      return this.#parse(JSON.parse(readFileSync(this.path, "utf8")));
    } catch (error) {
      if (isMissing(error)) { return undefined; }
      throw new Error(`The saved mail settings in ${this.path} cannot be used. Run /mail setup again.`, { cause: error });
    }
  }

  save(value: T): void {
    const directory = dirname(this.path);
    mkdirSync(directory, { recursive: true });
    chmodSync(directory, 0o700);
    const temporary = `${this.path}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
      renameSync(temporary, this.path);
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  remove(): void {
    rmSync(this.path, { force: true });
  }
}
