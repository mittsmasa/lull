import app from "@/server";

const handler = (req: Request) => app.fetch(req);

export {
  handler as DELETE,
  handler as GET,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
