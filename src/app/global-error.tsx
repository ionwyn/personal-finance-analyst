"use client";

/**
 * The last resort, when even the frame around every page fails. The app's styles, fonts and
 * theme aren't there then, so this brings its own and follows the device's light or dark mode.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body
        style={{
          minHeight: "100dvh",
          margin: 0,
          padding: 24,
          boxSizing: "border-box",
          display: "grid",
          placeContent: "center",
          justifyItems: "start",
          fontFamily: "system-ui, sans-serif",
          lineHeight: 1.5,
        }}
      >
        <title>WYN Financial didn’t load</title>
        <h1 style={{ margin: 0, fontSize: 26 }}>WYN Financial didn’t load</h1>
        <p>Something went wrong on our side. Your data is safe.</p>
        <button
          type="button"
          onClick={() => retry()}
          style={{
            font: "inherit",
            padding: "8px 16px",
            border: "1px solid GrayText",
            borderRadius: 8,
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
