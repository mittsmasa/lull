import type { Preview } from "@storybook/nextjs-vite";
import { useEffect } from "react";
import vrtPreview from "storybook-addon-vrt/preview";
import { css } from "@/styled-system/css";
import "../src/app/globals.css";
import { fontVariables } from "../src/lib/fonts";

const WithFontVariables = ({ children }: { children: React.ReactNode }) => {
  useEffect(() => {
    document.body.classList.add(...fontVariables);
    return () => {
      document.body.classList.remove(...fontVariables);
    };
  }, []);

  return <>{children}</>;
};

const preview: Preview = {
  decorators: [
    ...vrtPreview.decorators,
    (Story) => (
      <WithFontVariables>
        <div className={css({ bg: "paper", fontFamily: "sans", color: "ink" })}>
          <Story />
        </div>
      </WithFontVariables>
    ),
  ],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    a11y: {
      test: "todo",
    },
  },
};

export default preview;
