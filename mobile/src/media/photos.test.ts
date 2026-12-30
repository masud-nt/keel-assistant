import { tidyPhotos } from "./photos";

const mockFiles = new Set<string>();
jest.mock("expo-file-system", () => {
  class File {
    name: string;
    constructor(name: string) {
      this.name = name;
    }
    delete() {
      mockFiles.delete(this.name);
    }
  }
  return { File, Paths: { document: "docs" }, Directory: class { create() {} list = () => [...mockFiles].map((name) => new File(name)); } };
});
jest.mock("./expoMedia", () => ({}));

const photo = (name: string) => ({ uri: `file:///docs/waiting-photos/${name}.jpg`, thumb: `file:///docs/waiting-photos/${name}-small.jpg`, width: 1, height: 1 });

it("keeps the photos someone still needs and deletes the rest", () => {
  for (const f of ["waiting.jpg", "waiting-small.jpg", "sent.jpg", "sent-small.jpg"]) mockFiles.add(f);
  tidyPhotos([photo("waiting")]);
  expect([...mockFiles]).toEqual(["waiting.jpg", "waiting-small.jpg"]);
});
