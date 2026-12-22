import { Context, Effect, Layer } from "effect";
import { Files, FilesError } from "files-sdk";
import { neon } from "files-sdk/neon";

import { Invalid, Unavailable } from "@/shared/api";

const MAX_BYTES = 10 * 1024 * 1024;

type FileRef = { readonly id: string; readonly workspace_id: string };

// The workspace id is part of the key, and the server checked it, so a file
// uploaded to one workspace can't be attached in another.
const keyOf = (file: FileRef) => `${file.workspace_id}/${file.id}`;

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
    readonly sizeOf: (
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
        Effect.tapError((cause) => Effect.logError("Storage failed", cause)),
        Effect.mapError(
          () => new Unavailable({ message: "File storage is unavailable." }),
        ),
      );

    return {
      signUpload: (file, contentType) =>
        call(async () => {
          const target = await files.signedUploadUrl(keyOf(file), {
            expiresIn: 120,
            contentType,
            minSize: 1,
            maxSize: MAX_BYTES,
          });
          // A size limit needs a POST policy. A PUT URL can't carry one.
          if (target.method !== "POST") throw new Error("Expected a POST URL.");
          return { url: target.url, fields: target.fields };
        }).pipe(Effect.withSpan("storage.sign_upload")),
      sizeOf: (file) =>
        call(async () => {
          try {
            return (await files.head(keyOf(file))).size;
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
          Effect.withSpan("storage.size_of"),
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
