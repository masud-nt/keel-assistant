import { ApiError } from "../api/http";
import { photoProblem } from "./problems";

it("says why a photo couldn't be added, not just that it couldn't", () => {
  expect(photoProblem(new ApiError(0, "network"))).toMatch(/offline/);
  expect(photoProblem(new ApiError(429, "daily_limit"))).toMatch(/for today/);
  expect(photoProblem(new ApiError(500))).toMatch(/moment/);
  expect(photoProblem(new Error("unreadable"))).toMatch(/moment/);
});
