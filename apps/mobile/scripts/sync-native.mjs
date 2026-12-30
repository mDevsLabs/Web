import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import raccourcis from "./shortcuts.json" with { type: "json" };

const androidMain = join("android", "app", "src", "main");
const iosApp = join("ios", "App", "App");

function ecrire(fichier, contenu) {
  mkdirSync(join(fichier, ".."), { recursive: true });
  writeFileSync(fichier, contenu);
}

if (existsSync(androidMain)) {
  const java = join(androidMain, "java", "app", "mai", "officiel", "mobile");
  mkdirSync(java, { recursive: true });
  const routes = raccourcis
    .map(({ id, title, path }) => `      {"${id}", "${title}", "${path}"}`)
    .join(",\n");

  ecrire(
    join(java, "MainActivity.java"),
    `package app.mai.officiel.mobile;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.drawable.Icon;
import java.util.ArrayList;
import java.util.List;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle state) {
    registerPlugin(QuizzlyWidgetPlugin.class);
    super.onCreate(state);
    publierRaccourcis();
    ouvrirRoute(getIntent());
  }
  @Override public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    ouvrirRoute(intent);
  }
  private void ouvrirRoute(Intent intent) {
    Uri uri = intent == null ? null : intent.getData();
    if (uri == null || !"mai".equals(uri.getScheme())) return;
    // C-24 : pour mai://may?approval=abc, « may » est l'autorité (host) et le chemin est vide.
    String path = uri.getPath();
    String host = uri.getHost();
    String route = (path == null || path.isEmpty())
      ? (host != null && !host.isEmpty() ? "/" + host : "/")
      : path;
    if (!route.startsWith("/")) route = "/" + route;
    // Allowlist stricte de segments alignée avec apps/desktop/src/deep-link.ts (SEC-26).
    if (route.contains("..") || route.contains("//") || route.contains("\\\\") || !route.matches("^/[a-zA-Z0-9/_-]*$")) {
      route = "/";
    }
    String firstSegment = route.split("/").length > 1 ? route.split("/")[1] : "";
    java.util.Set<String> allowedSegments = new java.util.HashSet<>(java.util.Arrays.asList(
      "", "agents", "audio", "chat", "images", "library", "may", "mcp",
      "pages", "planning", "projects", "quizzly", "settings", "site", "skills", "tools", "vibe"
    ));
    if (!allowedSegments.contains(firstSegment)) {
      return;
    }
    String query = uri.getEncodedQuery();
    String safeQuery = "";
    // C-10 : filtrer strictement la query string et revérifier l'origine finale.
    if (query != null && !query.isEmpty() && query.length() <= 512 && query.matches("^[a-zA-Z0-9._~=&%-]*$")) {
      safeQuery = "?" + query;
    }
    final String url = "https://mai-officiel.vercel.app" + route + safeQuery;
    Uri parsed = Uri.parse(url);
    if (!"https".equals(parsed.getScheme())
        || !"mai-officiel.vercel.app".equals(parsed.getHost())
        || parsed.getUserInfo() != null
        || (parsed.getPort() != -1 && parsed.getPort() != 443)) {
      return;
    }
    getBridge().getWebView().post(() -> getBridge().getWebView().loadUrl(url));
  }
  private void publierRaccourcis() {
    if (android.os.Build.VERSION.SDK_INT < 25) return;
    ShortcutManager manager = getSystemService(ShortcutManager.class);
    if (manager == null) return;
    List<ShortcutInfo> items = new ArrayList<>();
    String[][] routes = new String[][] {
${routes}
    };
    for (String[] route : routes) {
      Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("mai://" + route[2]), this, MainActivity.class);
      intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
      items.add(new ShortcutInfo.Builder(this, route[0]).setShortLabel(route[1]).setLongLabel(route[1]).setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher)).setIntent(intent).build());
    }
    manager.setDynamicShortcuts(items.subList(0, Math.min(items.size(), manager.getMaxShortcutCountPerActivity())));
  }
}
`
  );

  ecrire(
    join(java, "QuizzlyWidgetPlugin.java"),
    `package app.mai.officiel.mobile;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

@CapacitorPlugin(name = "QuizzlyWidget")
public class QuizzlyWidgetPlugin extends Plugin {
  private static final String ALLOWED_ORIGIN_HOST = "mai-officiel.vercel.app";
  private static final Set<String> ALLOWED_KEYS = new HashSet<>(
    Arrays.asList("niveau", "streakCount", "weeklyXp", "xp")
  );

  private static boolean isTrustedOrigin(String rawUrl) {
    if (rawUrl == null || rawUrl.isEmpty()) return false;
    Uri parsed = Uri.parse(rawUrl);
    return "https".equals(parsed.getScheme())
      && ALLOWED_ORIGIN_HOST.equals(parsed.getHost())
      && parsed.getUserInfo() == null
      && (parsed.getPort() == -1 || parsed.getPort() == 443);
  }

  private static Integer readStrictInt(JSObject data, String key, int min, int max) {
    Object raw = data.opt(key);
    if (!(raw instanceof Number)) return null;
    double d = ((Number) raw).doubleValue();
    if (!Double.isFinite(d) || d != Math.rint(d)) return null;
    if (d < min || d > max) return null;
    return (int) d;
  }

  @PluginMethod public void updateScore(PluginCall call) {
    // C-10 : n'accepter que les appels issus de l'origine autorisée et rejeter
    // toute clé inconnue ou valeur hors contrat au lieu de corriger en silence.
    getBridge().getActivity().runOnUiThread(() -> {
      String currentUrl = getBridge().getWebView() != null ? getBridge().getWebView().getUrl() : null;
      if (!isTrustedOrigin(currentUrl)) {
        call.reject("Origine WebView non autorisée.");
        return;
      }
      JSObject data = call.getData();
      if (data == null) {
        call.reject("Paramètres invalides.");
        return;
      }
      Iterator<String> keys = data.keys();
      while (keys.hasNext()) {
        if (!ALLOWED_KEYS.contains(keys.next())) {
          call.reject("Clé non autorisée.");
          return;
        }
      }
      Integer niveau = readStrictInt(data, "niveau", 1, 999);
      Integer streakCount = readStrictInt(data, "streakCount", 0, 100000);
      Integer weeklyXp = readStrictInt(data, "weeklyXp", 0, 10000000);
      Integer xp = readStrictInt(data, "xp", 0, 100000000);
      if (niveau == null || streakCount == null || weeklyXp == null || xp == null) {
        call.reject("Paramètres numériques invalides ou hors bornes.");
        return;
      }
      String safeJson = "{\\"niveau\\":" + niveau + ",\\"streakCount\\":" + streakCount + ",\\"weeklyXp\\":" + weeklyXp + ",\\"xp\\":" + xp + "}";
      Context context = getContext();
      context.getSharedPreferences("mai_quizzly", Context.MODE_PRIVATE).edit().putString("score", safeJson).apply();
      AppWidgetManager manager = AppWidgetManager.getInstance(context);
      int[] ids = manager.getAppWidgetIds(new ComponentName(context, QuizzlyWidgetProvider.class));
      new QuizzlyWidgetProvider().onUpdate(context, manager, ids);
      call.resolve();
    });
  }
}
`
  );

  ecrire(
    join(java, "QuizzlyWidgetProvider.java"),
    `package app.mai.officiel.mobile;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;
import org.json.JSONObject;

public class QuizzlyWidgetProvider extends AppWidgetProvider {
  @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
    JSONObject score;
    try { score = new JSONObject(context.getSharedPreferences("mai_quizzly", Context.MODE_PRIVATE).getString("score", "{}")); } catch (Exception ignored) { score = new JSONObject(); }
    for (int id : ids) {
      RemoteViews view = new RemoteViews(context.getPackageName(), R.layout.mai_widget);
      view.setTextViewText(R.id.widget_level, "Niveau " + score.optInt("niveau", 1));
      view.setTextViewText(R.id.widget_xp, score.optInt("xp", 0) + " XP · " + score.optInt("weeklyXp", 0) + " cette semaine");
      view.setTextViewText(R.id.widget_streak, "Série " + score.optInt("streakCount", 0) + " jours");
      setRoute(context, view, R.id.widget_root, "/quizzly");
      setRoute(context, view, R.id.widget_vibe, "/vibe");
      setRoute(context, view, R.id.widget_quizzly, "/quizzly");
      manager.updateAppWidget(id, view);
    }
  }
  private void setRoute(Context context, RemoteViews view, int viewId, String route) {
    Intent intent = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW).setData(Uri.parse("mai://" + route)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pending = PendingIntent.getActivity(context, route.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    view.setOnClickPendingIntent(viewId, pending);
  }
}
`
  );

  ecrire(
    join(androidMain, "res", "layout", "mai_widget.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/widget_root" android:layout_width="match_parent" android:layout_height="match_parent" android:orientation="vertical" android:padding="14dp" android:background="#171717">
  <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="mAI · QUZZLY" android:textColor="#bdbdbd" android:textSize="11sp" android:textStyle="bold" />
  <TextView android:id="@+id/widget_level" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginTop="5dp" android:text="Niveau 1" android:textColor="#ffffff" android:textSize="18sp" android:textStyle="bold" />
  <TextView android:id="@+id/widget_xp" android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="0 XP · 0 cette semaine" android:textColor="#dddddd" android:textSize="13sp" />
  <TextView android:id="@+id/widget_streak" android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginBottom="8dp" android:text="Série 0 jours" android:textColor="#dddddd" android:textSize="13sp" />
  <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:orientation="horizontal">
    <TextView android:id="@+id/widget_vibe" android:layout_width="0dp" android:layout_height="44dp" android:layout_marginStart="6dp" android:layout_weight="1" android:gravity="center" android:text="Vibe" android:textColor="#ffffff" android:background="#303030" />
    <TextView android:id="@+id/widget_quizzly" android:layout_width="0dp" android:layout_height="44dp" android:layout_marginStart="6dp" android:layout_weight="1" android:gravity="center" android:text="Quizzly" android:textColor="#ffffff" android:background="#303030" />
  </LinearLayout>
</LinearLayout>
`
  );
  ecrire(
    join(androidMain, "res", "xml", "mai_widget_info.xml"),
    `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android" android:minWidth="250dp" android:minHeight="150dp" android:initialLayout="@layout/mai_widget" android:resizeMode="horizontal|vertical" android:updatePeriodMillis="0" android:widgetCategory="home_screen" />
`
  );

  const manifestPath = join(androidMain, "AndroidManifest.xml");
  let manifest = readFileSync(manifestPath, "utf8");
  if (!manifest.includes("android.permission.POST_NOTIFICATIONS")) {
    manifest = manifest.replace(
      "<application",
      `    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n\n    <application`
    );
  }
  if (!manifest.includes("QuizzlyWidgetProvider")) {
    manifest = manifest.replace(
      "        <activity",
      `        <receiver android:name=".QuizzlyWidgetProvider" android:exported="false">
            <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/mai_widget_info" />
        </receiver>
        <activity`
    );
  }
  if (!manifest.includes('android:scheme="mai"')) {
    manifest = manifest.replace(
      "            </intent-filter>\n\n        </activity>",
      `            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="mai" />
            </intent-filter>

        </activity>`
    );
  }
  writeFileSync(manifestPath, manifest);
}

if (existsSync(iosApp)) {
  const MAX_IOS_APP_SHORTCUTS = 10;
  if (raccourcis.length > MAX_IOS_APP_SHORTCUTS) {
    throw new Error(
      `Apple autorise au maximum ${MAX_IOS_APP_SHORTCUTS} App Shortcuts par application (ExtractAppIntentsMetadata). ` +
      `Trouvé: ${raccourcis.length} raccourcis déclarés dans shortcuts.json.`
    );
  }

  const shortcutsPath = join(iosApp, "AppShortcuts.swift");
  const alreadyCustomized =
    existsSync(shortcutsPath) &&
    readFileSync(shortcutsPath, "utf8").includes("// @manual-shortcuts");

  if (!alreadyCustomized) {
    const shortcuts = raccourcis
      .map(({ title, path, phrase, phrases }) => {
        const phrasesList =
          Array.isArray(phrases) && phrases.length > 0
            ? phrases
            : [phrase || title];
        const phrasesCode = phrasesList
          .map((p) => `"${p} dans \\(.applicationName)"`)
          .join(", ");
        return `        AppShortcut(intent: OuvrirRaccourciMAI(chemin: "${path}"), phrases: [${phrasesCode}], shortTitle: "${title}", systemImageName: "sparkles")`;
      })
      .join(",\n");
    ecrire(
      shortcutsPath,
      `#if canImport(AppIntents)
import AppIntents
import Foundation

@available(iOS 18.0, *)
enum DestinationMAI: String, AppEnum {
    case chat = "/"
    case search = "/search"
    case agents = "/agents"
    case may = "/may"
    case images = "/images"
    case library = "/library"
    case projects = "/projects"
    case planning = "/planning"
    case skills = "/skills"
    case vibe = "/vibe"
    case vibeMessages = "/vibe/messages"
    case vibeProfile = "/vibe/profile"
    case quizzly = "/quizzly"
    case quizzlyApprentissage = "/quizzly/apprentissage"
    case quizzlyLigues = "/quizzly/ligues"
    case quizzlyQuetes = "/quizzly/quetes"
    case settings = "/settings"

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Destination mAI"
    static var caseDisplayRepresentations: [DestinationMAI: DisplayRepresentation] = [
        .chat: "Nouveau chat",
        .search: "Rechercher",
        .agents: "Mode Agent",
        .may: "May",
        .images: "Créer une image",
        .library: "Bibliothèque",
        .projects: "Projets",
        .planning: "Planification",
        .skills: "Skills",
        .vibe: "Fil Vibe",
        .vibeMessages: "Messages Vibe",
        .vibeProfile: "Profil Vibe",
        .quizzly: "Scores Quizzly",
        .quizzlyApprentissage: "Apprendre Quizzly",
        .quizzlyLigues: "Ligues Quizzly",
        .quizzlyQuetes: "Quêtes Quizzly",
        .settings: "Réglages"
    ]
}

@available(iOS 18.0, *)
struct OuvrirSectionMAI: AppIntent {
    static var title: LocalizedStringResource = "Ouvrir une section mAI"
    static var openAppWhenRun = true
    @Parameter(title: "Section", default: .chat) var section: DestinationMAI
    init() { self.section = .chat }
    init(section: DestinationMAI) { self.section = section }
    func perform() async throws -> some IntentResult & OpensIntent {
        let chemin = section.rawValue
        let cheminValide = chemin.hasPrefix("/") ? chemin : "/" + chemin
        guard let url = URL(string: "mai://" + cheminValide) else {
            throw NSError(
                domain: "OuvrirSectionMAI",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "URL invalide: mai://\\(cheminValide)"]
            )
        }
        return .result(opensIntent: OpenURLIntent(url))
    }
}

@available(iOS 18.0, *)
struct OuvrirRaccourciMAI: AppIntent {
    static var title: LocalizedStringResource = "Ouvrir mAI"
    static var openAppWhenRun = true
    @Parameter(title: "Chemin") var chemin: String
    init() { chemin = "/" }
    init(chemin: String) { self.chemin = chemin }
    func perform() async throws -> some IntentResult & OpensIntent {
        let cheminValide = chemin.hasPrefix("/") ? chemin : "/" + chemin
        guard let url = URL(string: "mai://" + cheminValide) else {
            throw NSError(
                domain: "OuvrirRaccourciMAI",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "URL invalide: mai://\\(cheminValide)"]
            )
        }
        return .result(opensIntent: OpenURLIntent(url))
    }
}

@available(iOS 18.0, *)
struct RaccourcisMAI: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] = [
${shortcuts}
    ]
    static var shortcutTileColor: ShortcutTileColor = .blue
}
#endif
`
    );
  }

  // Capacitor 9 génère un cycle de vie SwiftUI : `AppDelegate` n'expose plus `window`
  // et les URL sont livrées à `App.swift` via `.onOpenURL`. Le lien profond est donc
  // résolu par un point d'entrée unique, retrouvant le contrôleur Capacitor dans la
  // hiérarchie de la scène (la WebView n'est pas la racine de la fenêtre).
  const helperMAI = `
// mAI : charge la route d'un lien mai:// dans la WebView Capacitor.
func maiOuvrirLien(_ url: URL) -> Bool {
    guard url.scheme == "mai" else { return false }
    let hote = url.host.flatMap { $0.isEmpty ? nil : "/" + $0 } ?? "/"
    let cheminBrut = url.path.isEmpty ? hote : url.path
    let cheminNorm = cheminBrut.hasPrefix("/") ? cheminBrut : "/" + cheminBrut
    let autorise = !cheminNorm.contains("..")
        && !cheminNorm.contains("//")
        && !cheminNorm.contains("\\\\")
        && cheminNorm.range(of: "^/[a-zA-Z0-9/_-]*$", options: .regularExpression) != nil
    let chemin = autorise ? cheminNorm : "/"
    let requete: String = {
        guard let brute = url.query, !brute.isEmpty, brute.count <= 512,
              brute.range(of: "^[a-zA-Z0-9._~=&%-]*$", options: .regularExpression) != nil
        else { return "" }
        return "?" + brute
    }()
    guard let route = URL(string: "https://mai-officiel.vercel.app" + chemin + requete),
          let composants = URLComponents(url: route, resolvingAgainstBaseURL: false),
          composants.scheme == "https",
          composants.host == "mai-officiel.vercel.app",
          composants.user == nil,
          composants.password == nil,
          composants.port == nil || composants.port == 443
    else { return false }
    guard let racine = UIApplication.shared.connectedScenes
        .compactMap({ $0 as? UIWindowScene })
        .flatMap({ $0.windows })
        .first(where: { $0.isKeyWindow })?
        .rootViewController
    else { return false }
    func chercher(_ controleur: UIViewController) -> CAPBridgeViewController? {
        if let bridge = controleur as? CAPBridgeViewController { return bridge }
        return controleur.children.lazy.compactMap(chercher).first
    }
    guard let bridge = chercher(racine) else { return false }
    DispatchQueue.main.async { bridge.bridgedWebView?.load(URLRequest(url: route)) }
    return true
}
`;

  function insererDansClasseAppDelegate(contenu, methode) {
    const marqueurHelper = "\n// mAI : charge la route";
    const idxHelper = contenu.indexOf(marqueurHelper);
    const finClasse =
      idxHelper !== -1
        ? contenu.lastIndexOf("\n}", idxHelper)
        : contenu.lastIndexOf("\n}");
    if (finClasse === -1) return contenu;
    return `${contenu.slice(0, finClasse)}${methode}${contenu.slice(finClasse)}`;
  }

  const delegatePath = join(iosApp, "AppDelegate.swift");
  if (existsSync(delegatePath)) {
    let delegate = readFileSync(delegatePath, "utf8");
    if (!delegate.includes("func maiOuvrirLien")) {
      // Migration d'un `ios/` local déjà patché par l'ancienne version Capacitor 8.
      delegate = delegate
        .replace(
          /\n    func application\(_ app: UIApplication, open url: URL, options: \[UIApplication\.OpenURLOptionsKey: Any\] = \[:\]\) -> Bool \{[\s\S]*?\n    \}\n/,
          "\n"
        )
        .replace(
          "import Capacitor",
          delegate.includes("import WebKit")
            ? "import Capacitor"
            : "import Capacitor\nimport WebKit"
        );
      delegate = `${delegate.trimEnd()}\n${helperMAI}`;
    }
    if (!delegate.includes("maiOuvrirLien(url)")) {
      const needle =
        "        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)";
      if (delegate.includes(needle)) {
        delegate = delegate.replace(
          needle,
          `        if maiOuvrirLien(url) { return true }\n${needle}`
        );
      } else {
        const method = `
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if maiOuvrirLien(url) { return true }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }
`;
        delegate = insererDansClasseAppDelegate(delegate, method);
      }
    }
    if (!delegate.includes("didRegisterForRemoteNotificationsWithDeviceToken")) {
      const apnsMethods = `
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
`;
      delegate = insererDansClasseAppDelegate(delegate, apnsMethods);
    }
    writeFileSync(delegatePath, delegate);
  }

  const appSwiftPath = join(iosApp, "App.swift");
  if (existsSync(appSwiftPath)) {
    let appSwift = readFileSync(appSwiftPath, "utf8");
    if (
      appSwift.includes("SceneDelegateProxy.shared.handle(openURL: url)") &&
      !appSwift.includes("maiOuvrirLien(url)")
    ) {
      appSwift = appSwift.replace(
        "SceneDelegateProxy.shared.handle(openURL: url)",
        "if !maiOuvrirLien(url) { SceneDelegateProxy.shared.handle(openURL: url) }"
      );
      writeFileSync(appSwiftPath, appSwift);
    }
  }

  function insererDansDictRacine(plist, bloc) {
    // Le dernier `</dict>` ferme toujours le dictionnaire racine de Info.plist
    // (les sous-dictionnaires comme UIApplicationSceneManifest précèdent).
    const idx = plist.lastIndexOf("</dict>");
    if (idx === -1) return plist;
    return `${plist.slice(0, idx)}${bloc}\n${plist.slice(idx)}`;
  }

  const plistPath = join(iosApp, "Info.plist");
  if (existsSync(plistPath)) {
    let plist = readFileSync(plistPath, "utf8");
    if (!plist.includes("remote-notification")) {
      plist = insererDansDictRacine(
        plist,
        `\t<key>UIBackgroundModes</key>\n\t<array><string>remote-notification</string></array>`
      );
      writeFileSync(plistPath, plist);
    }
    if (!plist.includes("mai-raccourcis")) {
      plist = insererDansDictRacine(
        plist,
        `\t<key>CFBundleURLTypes</key>
\t<array>
\t\t<dict>
\t\t\t<key>CFBundleURLName</key><string>mai-raccourcis</string>
\t\t\t<key>CFBundleURLSchemes</key><array><string>mai</string></array>
\t\t</dict>
\t</array>`
      );
      writeFileSync(plistPath, plist);
    }
  }

  const projectPath = join("ios", "App", "App.xcodeproj", "project.pbxproj");
  if (existsSync(projectPath)) {
    let project = readFileSync(projectPath, "utf8");
    if (!project.includes("AppShortcuts.swift")) {
      const fileRef = "A11A00000000000000000002";
      const buildRef = "A11A00000000000000000001";
      project = project
        .replace(
          "/* Begin PBXBuildFile section */",
          `/* Begin PBXBuildFile section */\n\t\t${buildRef} /* AppShortcuts.swift in Sources */ = {isa = PBXBuildFile; fileRef = ${fileRef} /* AppShortcuts.swift */; };`
        )
        .replace(
          "/* Begin PBXFileReference section */",
          `/* Begin PBXFileReference section */\n\t\t${fileRef} /* AppShortcuts.swift */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = AppShortcuts.swift; sourceTree = "<group>"; };`
        )
        .replace(
          "504EC3071FED79650016851F /* AppDelegate.swift */,",
          `504EC3071FED79650016851F /* AppDelegate.swift */,\n\t\t\t\t${fileRef} /* AppShortcuts.swift */,`
        )
        .replace(
          "504EC3081FED79650016851F /* AppDelegate.swift in Sources */,",
          `504EC3081FED79650016851F /* AppDelegate.swift in Sources */,\n\t\t\t\t${buildRef} /* AppShortcuts.swift in Sources */,`
        );
      writeFileSync(projectPath, project);
    }
  }
}

console.log(
  `Configuration native des ${raccourcis.length} raccourcis mAI (App Intents iOS, Shortcuts Android, widget Quizzly) terminée.`
);
