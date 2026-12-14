import { AppError } from "@utils/app-error";

export const throwError: (
  statusCode: number,
  title: string,
  description: string,
) => never = (statusCode, title, description) => {
  throw new AppError(statusCode, title, description);
};
