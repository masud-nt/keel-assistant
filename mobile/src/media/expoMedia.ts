import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { File } from "expo-file-system";
import { prepareImage, type Resizer } from "./prepareImage";
export type Picked = { uri: string; width: number; height: number };

export const expoResizer: Resizer = async (uri, size, quality) => {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.resize(size);
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ compress: quality, format: SaveFormat.JPEG });
  return { uri: out.uri, width: out.width, height: out.height };
};

export const expoMediaDeps = {
  prepare: (uri: string, w: number, h: number) => prepareImage(uri, w, h, expoResizer),
  read: (uri: string) => new File(uri).arrayBuffer(),
};

export async function pickFromLibrary(limit: number): Promise<Picked[]> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: Math.max(1, limit), quality: 1 });
  return r.canceled ? [] : r.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

/** Returns null if the camera permission was denied. */
export async function pickFromCamera(): Promise<Picked[] | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1 });
  return r.canceled ? [] : r.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}
