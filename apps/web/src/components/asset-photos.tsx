import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Skeleton } from "~/components/ui/skeleton";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Spinner } from "~/components/ui/spinner";
import { ImageDecodeError, PHOTO_ACCEPT, compressImage, isImageFile } from "~/lib/image-compress";

const PHOTO_MAX_BYTES = 25 * 1024 * 1024;

/**
 * Photos on one asset: the preview large, the rest as thumbnails. Users who
 * can record photos can upload one from this browser (HEIC is converted to
 * JPEG first), choose the preview, or remove a photo.
 */
export function AssetPhotos({ assetId, canWrite }: { assetId: Id<"assets">; canWrite: boolean }) {
  const listed = useQuery(api.attachments.listForOwner, { ownerTable: "assets", assetId });
  const generateUploadUrl = useMutation(api.attachments.generateUploadUrl);
  const record = useMutation(api.attachments.record);
  const setPreview = useMutation(api.attachments.setPreview);
  const removePhoto = useMutation(api.attachments.remove);
  const inputRef = useRef<HTMLInputElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "preview" | "remove" | null>(null);

  const photos = (listed?.attachments ?? []).filter((row) => row.kind === "photo" && row.url);
  const preview = photos.find((row) => row.isPreview) ?? photos[0];
  const selected = photos.find((row) => row.id === selectedId) ?? preview;

  async function upload(file: File) {
    if (!isImageFile(file)) {
      toast.error("Photos must be images.");
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      toast.error("That image is too large.");
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.error("You're offline. Photos need a connection to upload.");
      return;
    }
    setBusy("upload");
    try {
      const blob = await compressImage(file, "photo");
      const { uploadUrl } = await generateUploadUrl({});
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": blob.type },
        body: blob,
      });
      if (!response.ok) {
        throw new Error(`Upload failed (${response.status}).`);
      }
      const { storageId } = (await response.json()) as { storageId: string };
      await record({
        ownerTable: "assets",
        assetId,
        storageId,
        kind: "photo",
        fileName: photoFileName(file.name, blob.type),
        contentType: blob.type,
      });
      setSelectedId(null);
      toast.success("Photo added.");
    } catch (error) {
      toast.error(error instanceof ImageDecodeError ? error.message : readConvexError(error, "Photo upload failed."));
    } finally {
      setBusy(null);
    }
  }

  async function choosePreview(attachmentId: Id<"attachments">) {
    setBusy("preview");
    try {
      await setPreview({ assetId, attachmentId });
      toast.success("Preview photo updated.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not set the preview."));
    } finally {
      setBusy(null);
    }
  }

  async function remove(attachmentId: Id<"attachments">) {
    setBusy("remove");
    try {
      await removePhoto({ assetId, attachmentId });
      setSelectedId(null);
      toast.success("Photo removed.");
    } catch (error) {
      toast.error(readConvexError(error, "Could not remove the photo."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-sm font-medium">Photos</h2>
        {canWrite ? (
          <>
            <input
              ref={inputRef}
              type="file"
              accept={PHOTO_ACCEPT}
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) {
                  void upload(file);
                }
              }}
            />
            <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => inputRef.current?.click()}>
              {busy === "upload" ? <Spinner /> : null}
              Add photo
            </Button>
          </>
        ) : null}
      </div>
      <div className="rounded-lg border p-4 flex flex-col gap-3">
        {listed === undefined ? (
          <Skeleton className="aspect-[4/3] w-full" aria-label="Loading photos…" />
        ) : photos.length === 0 || !selected ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No photos yet</EmptyTitle>
              <EmptyDescription>
                {canWrite ? "Add a photo from this computer or the Nidus Field app." : "Photos added in the field show here."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <>
            <div className="relative overflow-hidden rounded-md border bg-muted">
              <img
                src={selected.url ?? undefined}
                alt={selected.isPreview ? "Preview photo" : "Asset photo"}
                className="aspect-[4/3] w-full object-contain"
              />
              {selected.isPreview ? <Badge className="absolute top-2 left-2">Preview</Badge> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  aria-label={photo.isPreview ? "Show preview photo" : "Show photo"}
                  aria-pressed={photo.id === selected.id}
                  onClick={() => setSelectedId(photo.id)}
                  className={`relative size-16 overflow-hidden rounded-md border-2 ${
                    photo.id === selected.id ? "border-primary" : "border-transparent"
                  }`}
                >
                  <img src={photo.url ?? undefined} alt="" className="size-full object-cover" />
                  {photo.isPreview ? (
                    <span className="absolute right-0 bottom-0 rounded-tl bg-primary px-1 text-[10px] text-primary-foreground">
                      Preview
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
            {canWrite ? (
              <div className="flex flex-wrap gap-2">
                {!selected.isPreview ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null}
                    onClick={() => void choosePreview(selected.id)}
                  >
                    {busy === "preview" ? <Spinner /> : null}
                    Set as preview
                  </Button>
                ) : null}
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" variant="outline" disabled={busy !== null}>
                      {busy === "remove" ? <Spinner /> : null}
                      Remove photo
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove this photo?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The photo is deleted from this asset and cannot be recovered.
                        {selected.isPreview && photos.length > 1 ? " The newest remaining photo becomes the preview." : ""}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={() => void remove(selected.id)}>
                        Remove photo
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function photoFileName(original: string, type: string) {
  const base = original.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 80) || "photo";
  return `${base}.${type === "image/jpeg" ? "jpg" : (type.split("/")[1] ?? "img")}`;
}
