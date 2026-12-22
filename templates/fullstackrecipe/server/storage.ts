import { Context, Effect, Layer } from "effect";
import { Files, FilesError } from "files-sdk";
import { neon } from "files-sdk/neon";

import { Invalid, Unavailable } from "@/shared/api";

const MAX_BYTES = 10 * 1024 * 1024;

type FileRef = { readonly id: string; readonly workspace_id: string };

// The workspace id is part of the key, and the server checked it, so a file
// uploaded to one workspace can't be attached in another.
const keyOf = (file: FileRef) => `${file.workspace_id}/${file.id}`;

// An upload address works more than once until it expires. So uploads land
// here, and `accept` moves them to a key that no browser can write to.
const pendingKeyOf = (file: FileRef) => `pending/${keyOf(file)}`;

// The bucket is private and its credential can read everything in it, so the
// browser only ever gets a URL for one file, for a short time.
export class Storage extends Context.Service<
  Storage,
  {
    readonly signUpload: (
      file: FileRef,
      contentType: string,
    ) => Effect.Effect<
      { url: string; fields: Record<string, string> },
      Unavailable
    >;
    /** Takes an uploaded file into use, and returns its size. */
    readonly accept: (
      file: FileRef,
    ) => Effect.Effect<number, Invalid | Unavailable>;
    readonly signDownload: (
      file: FileRef,
      name: string,
    ) => Effect.Effect<string, Unavailable>;
    readonly remove: (files: readonly FileRef[]) => Effect.Effect<void>;
  }
>()("app/Storage", {
  make: Effect.gen(function* () {
    // Reads the AWS_* variables that `neon env pull` writes.
    const files = yield* Effect.sync(
      () => new Files({ adapter: neon({ bucket: "attachments" }) }),
    );
    const call = <A>(run: () => Promise<A>) =>
      Effect.tryPromise({ try: run, catch: (cause) => cause }).pipe(
        Effect.tapError((cause) =>
          Effect.logError("Storage failed", describe(cause)),
        ),
        Effect.mapError(
          () => new Unavailable({ message: "File storage is unavailable." }),
        ),
      );

    return {
      signUpload: (file, contentType) =>
        call(async () => {
          const target = await files.signedUploadUrl(pendingKeyOf(file), {
            expiresIn: 120,
            contentType,
            minSize: 1,
            maxSize: MAX_BYTES,
          });
          // A size limit needs a POST policy. A PUT URL can't carry one.
          if (target.method !== "POST") throw new Error("Expected a POST URL.");
          return { url: target.url, fields: target.fields };
        }).pipe(Effect.withSpan("storage.sign_upload")),
      accept: (file) =>
        call(async () => {
          try {
            const { size } = await files.head(pendingKeyOf(file));
            await files.move(pendingKeyOf(file), keyOf(file));
            return size;
          } catch (cause) {
            if (cause instanceof FilesError && cause.code === "NotFound") {
              return null;
            }
            throw cause;
          }
        }).pipe(
          Effect.flatMap((size) =>
            typeof size === "number"
              ? Effect.succeed(size)
              : Effect.fail(new Invalid({ message: "The upload is missing." })),
          ),
          Effect.withSpan("storage.accept"),
        ),
      signDownload: (file, name) =>
        call(() =>
          files.url(keyOf(file), {
            expiresIn: 60,
            // Always a download, so an uploaded HTML file never renders.
            responseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
          }),
        ).pipe(Effect.withSpan("storage.sign_download")),
      // The rows are already gone, so a failure here only leaves unused bytes.
      remove: (refs) =>
        refs.length === 0
          ? Effect.void
          : call(async () => {
              const { errors } = await files.delete(refs.map(keyOf));
              if (errors?.length) throw errors;
            }).pipe(Effect.ignore, Effect.withSpan("storage.remove")),
    };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make);
}

// The full error also carries the request that was sent.
const describe = (cause: unknown) =>
  cause instanceof FilesError
    ? { code: cause.code, message: cause.message }
    : cause;
