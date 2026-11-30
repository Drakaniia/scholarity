// Run from apps/mobile-tauri with JDK 17 (already used by the Android build):
// java android-launcher/LauncherIcons.java generate       # refresh checked-in Android icons
// java android-launcher/LauncherIcons.java install [main] # override a generated Tauri project
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.nio.file.*;
import javax.imageio.ImageIO;

class LauncherIcons {
    static final Color PAPER = new Color(0xFAFAF7);
    static final String ADAPTIVE = """
        <?xml version="1.0" encoding="utf-8"?>
        <adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
            <background android:drawable="@color/ic_launcher_background" />
            <foreground android:drawable="@mipmap/ic_launcher_foreground" />
        </adaptive-icon>
        """;

    static BufferedImage extractMark() throws Exception {
        BufferedImage source = ImageIO.read(Path.of("public/app-icon.png").toFile());
        if (source.getWidth() != 512 || source.getHeight() != 512)
            throw new IllegalArgumentException("Review the monogram crop for the new app-icon.png");
        // Crop the interlocking mark above the printed caption. Key out the low-chroma
        // paper, including the counters inside the letters, without flattening the inks.
        BufferedImage mark = new BufferedImage(224, 232, BufferedImage.TYPE_INT_ARGB);
        for (int y = 0; y < mark.getHeight(); y++) for (int x = 0; x < mark.getWidth(); x++) {
            int rgb = source.getRGB(120 + x, 83 + y);
            int r = (rgb >> 16) & 255, g = (rgb >> 8) & 255, b = rgb & 255;
            int chroma = Math.max(r, Math.max(g, b)) - Math.min(r, Math.min(g, b));
            int alpha = Math.min(255, Math.max(0, (chroma - 16) * 16));
            mark.setRGB(x, y, (alpha << 24) | (rgb & 0xffffff));
        }
        return mark;
    }

    static double inkRadius(BufferedImage mark) {
        double radius = 0;
        for (int y = 0; y < mark.getHeight(); y++) for (int x = 0; x < mark.getWidth(); x++) {
            if ((mark.getRGB(x, y) >>> 24) != 0)
                radius = Math.max(radius, Math.hypot(x + .5 - mark.getWidth() / 2., y + .5 - mark.getHeight() / 2.));
        }
        if (radius == 0) throw new IllegalArgumentException("Empty monogram crop");
        return radius;
    }

    enum Layer { FOREGROUND, LEGACY, ROUND }

    static void render(Path file, BufferedImage mark, double radius, double density, Layer layer) throws Exception {
        boolean adaptive = layer == Layer.FOREGROUND;
        int dp = adaptive ? 108 : 48, size = (int)(dp * density);
        // Supersample before box filtering so thin gold strokes survive mdpi rendering.
        int ss = 4;
        BufferedImage hi = new BufferedImage(size * ss, size * ss, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = hi.createGraphics();
        g.scale(density * ss, density * ss);
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setColor(PAPER);
        if (layer == Layer.LEGACY) g.fill(new RoundRectangle2D.Double(1, 1, 46, 46, 10, 10));
        if (layer == Layer.ROUND) g.fill(new Ellipse2D.Double(1, 1, 46, 46));
        // Adaptive: all ink inside a 62dp circle, leaving 2dp radial clearance in
        // Android's guaranteed 66dp safe circle, even with a circular launcher mask.
        double scale = (adaptive ? 31 : 19) / radius;
        g.translate(dp / 2., dp / 2.);
        g.scale(scale, scale);
        g.translate(-mark.getWidth() / 2., -mark.getHeight() / 2.);
        g.drawImage(mark, 0, 0, null);
        g.dispose();
        BufferedImage out = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        g = out.createGraphics();
        g.drawImage(hi.getScaledInstance(size, size, Image.SCALE_AREA_AVERAGING), 0, 0, null);
        g.dispose();
        ImageIO.write(out, "png", file.toFile());
    }

    static void generate(Path res) throws Exception {
        BufferedImage mark = extractMark();
        double radius = inkRadius(mark);
        String[] buckets = {"mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"};
        double[] scales = {1, 1.5, 2, 3, 4};
        for (int i = 0; i < buckets.length; i++) {
            Path dir = Files.createDirectories(res.resolve("mipmap-" + buckets[i]));
            render(dir.resolve("ic_launcher_foreground.png"), mark, radius, scales[i], Layer.FOREGROUND);
            render(dir.resolve("ic_launcher.png"), mark, radius, scales[i], Layer.LEGACY);
            render(dir.resolve("ic_launcher_round.png"), mark, radius, scales[i], Layer.ROUND);
        }
        Path adaptive = Files.createDirectories(res.resolve("mipmap-anydpi-v26"));
        Files.writeString(adaptive.resolve("ic_launcher.xml"), ADAPTIVE);
        Files.writeString(adaptive.resolve("ic_launcher_round.xml"), ADAPTIVE);
        Path values = Files.createDirectories(res.resolve("values"));
        Files.writeString(values.resolve("ic_launcher_background.xml"),
            "<resources><color name=\"ic_launcher_background\">#%06X</color></resources>\n".formatted(PAPER.getRGB() & 0xffffff));
    }

    public static void main(String[] args) throws Exception {
        if (args.length == 1 && args[0].equals("generate")) {
            generate(Path.of("src-tauri/icons/android"));
        } else if ((args.length == 1 || args.length == 2) && args[0].equals("install")) {
            Path main = Path.of(args.length == 2 ? args[1] : "src-tauri/gen/android/app/src/main");
            Path manifest = main.resolve("AndroidManifest.xml");
            String text = Files.readString(manifest);
            String icon = "android:icon=\"@mipmap/ic_launcher\"", round = "android:roundIcon=\"@mipmap/ic_launcher_round\"";
            if (text.indexOf(icon) < 0 || text.indexOf(icon) != text.lastIndexOf(icon) ||
                (text.contains("android:roundIcon=") && !text.contains(round)))
                throw new IllegalArgumentException("Unexpected generated manifest icon references; review launcher installation");
            generate(main.resolve("res"));
            if (!text.contains(round)) Files.writeString(manifest, text.replace(icon, icon + "\n        " + round));
        } else throw new IllegalArgumentException("Expected generate or install [generated main directory]");
    }
}
