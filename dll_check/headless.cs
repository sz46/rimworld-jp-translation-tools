using System;
using System.IO;
using System.Linq;
using System.Xml;
using System.Text;
using System.Reflection;
using System.Diagnostics;
using System.Collections;
using System.Collections.Generic;
using System.Text.RegularExpressions;
// ゲームの画面を開かずに, 本体 (Assembly-CSharp.dll, 1.7) の読み込み処理だけを起動時と同じ順に呼び, 定義と訳を組み立てる.
// 連携ツール (TwoGameJpCheck.dll) の統合と判定の処理も, ツールの中のものをそのまま呼ぶ.
// ゲームが書き込む場所 (saveDataPath, modsFolderPath) は, 始めに <作業フォルダ>/sandbox へ差し替える.
// 引数: 作業フォルダ, MODの一覧 (packageId, フォルダ, 名前 のTSV). そのほかの設定は環境変数 CHECK_* で precheck.js から渡される.
public static class Program
{
    static string WS = Environment.GetEnvironmentVariable("CHECK_WORKSHOP");
    static string GAME = Environment.GetEnvironmentVariable("CHECK_GAME");
    static string OUTD = "";
    static BindingFlags FL = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;
    static Assembly game;
    public static List<string> log = new List<string>();
    public static string phase = "";
    static string ver;
    static List<string> o = new List<string>();
    static void W(params string[] f)
    {
        o.Add(string.Join("\t", f.Select(x => (x ?? "").Replace("\r", "").Replace("\n", "\u0002").Replace("\t", "\u0003"))));
    }
    static Type T(string n)
    {
        var t = game.GetType(n, false);
        if (t == null)
            throw new Exception("type " + n);
        return t;
    }
    static FieldInfo Fi(Type t, string n)
    {
        for (var x = t; x != null; x = x.BaseType)
        {
            var f = x.GetField(n, FL | BindingFlags.DeclaredOnly);
            if (f != null)
                return f;
        }
        return null;
    }
    static object G(object ob, string n)
    {
        return Fi(ob.GetType(), n).GetValue(ob);
    }
    static object GS(string t, string n)
    {
        return Fi(T(t), n).GetValue(null);
    }
    static void SS(string t, string n, object v)
    {
        Fi(T(t), n).SetValue(null, v);
    }
    static object C(object target, Type t, string n, params object[] a)
    {
        var m = t.GetMethods(FL).First(
            q => q.Name == n && !q.IsGenericMethodDefinition && q.GetParameters().Length == a.Length &&
                 q.GetParameters()
                     .Select((p, i) => a[i] == null || p.ParameterType.IsByRef || p.ParameterType.IsAssignableFrom(a[i].GetType()))
                     .All(z => z));
        return m.Invoke(target, a);
    }
    static object CS(string t, string n, params object[] a)
    {
        return C(null, T(t), n, a);
    }
    public static bool Cap(string kind, object text)
    {
        lock (log) log.Add(phase + "\t" + kind + "\t" + (text == null ? "" : text.ToString()));
        return false;
    }
    public static bool PE(object __0)
    {
        return Cap("ERROR", __0);
    }
    public static bool PW(object __0)
    {
        return Cap("WARN", __0);
    }
    public static bool PM(object __0)
    {
        return false;
    }
    public static bool VS(ref string __result)
    {
        __result = ver + ".0";
        return false;
    }
    public static bool VB(ref string __result)
    {
        __result = ver;
        return false;
    }
    public static bool VV(ref Version __result)
    {
        __result = new Version(ver + ".0");
        return false;
    }
    public static bool LFR(object __0)
    {
        var p = __0.GetType().GetProperty("FullPath", FL);
        lock (lfr) lfr.Add((p == null ? __0.ToString() : (string)p.GetValue(__0, null)).Replace('\\', '/'));
        return true;
    }
    static List<string> lfr = new List<string>();
    static string Nz(string s)
    {
        return (s ?? "").Replace("\r", "").Replace("\\n", "\n").Trim();
    }
    public static bool HC(object __instance, ref int __result)
    {
        __result = System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(__instance);
        return false;
    }
    static Type[] Part2(Assembly x)
    {
        try
        {
            return x.GetTypes();
        }
        catch (ReflectionTypeLoadException e)
        {
            return e.Types.Where(q => q != null).ToArray();
        }
    }
    static Type[] Part(Assembly asm, out bool bad)
    {
        bad = false;
        try
        {
            return asm.GetTypes();
        }
        catch (ReflectionTypeLoadException e)
        {
            bad = true;
            return e.LoaderExceptions.All(x => x.Message.Contains("inaccessible interface")) ? e.Types.Where(x => x != null).ToArray()
                                                                                             : null;
        }
    }
    public static bool AU(object __0, ref bool __result)
    {
        bool bad;
        if (Part((Assembly)__0, out bad) == null || !bad)
            return true;
        __result = true;
        return false;
    }
    static object atList;
    static int atN = -1;
    public static bool AT(ref object __result)
    {
        var ass = ((IEnumerable)CS("Verse.GenTypes", "get_AllActiveAssemblies")).Cast<Assembly>().ToList();
        bool any = false;
        var l = new List<Type>();
        lock (log)
        {
            if (atN == ass.Count && atList != null)
            {
                __result = atList;
                return false;
            }
            foreach (var x in ass)
            {
                bool bad;
                var ts = Part(x, out bad);
                if (ts == null)
                    return true;
                any |= bad;
                l.AddRange(ts);
            }
            if (!any)
                return true;
            atList = l.Distinct().ToList();
            atN = ass.Count;
            __result = atList;
            return false;
        }
    }
    public static bool SKIP()
    {
        return false;
    }
    static void Step(string n, Action a)
    {
        phase = n;
        var s = Stopwatch.StartNew();
        try
        {
            a();
        }
        catch (Exception e)
        {
            var i = e;
            while (i is TargetInvocationException && i.InnerException != null)
                i = i.InnerException;
            W("STEPFAIL", n, i.ToString());
            Console.WriteLine("  !! " + n + " " + i.ToString().Split('\n')[0]);
        }
        W("TIME", n, s.ElapsedMilliseconds.ToString());
        Console.WriteLine(DateTime.Now.ToString("HH:mm:ss") + " " + n + " " + s.ElapsedMilliseconds + "ms mem " +
                          (GC.GetTotalMemory(false) >> 20) + "MB log " + log.Count);
    }
    class Poss
    {
        public string sug, norm, val, field, owner;
        public List<string> list;
        public bool allowed, full;
        public FieldInfo fi;
        public object def;
        public string type;
    }
    static List<Poss> poss = new List<Poss>();
    static string curType;
    static Func<object, bool> isModDef;
    public static void Trav(string sug, string norm, bool isColl, string cur, IEnumerable<string> coll, bool allowed, bool full,
                            FieldInfo fi, object def)
    {
        if (!allowed)
            return;
        poss.Add(new Poss { sug = sug, norm = norm, val = cur, list = isColl ? (coll == null ? new List<string>() : coll.ToList()) : null,
                            allowed = allowed, full = full, fi = fi, def = def, type = curType, field = fi.Name,
                            owner = fi.DeclaringType.Name });
    }

    static Type AJ;
    static Assembly plug;
    static object NT(string n)
    {
        return Activator.CreateInstance(plug.GetType("TwoGameJpCheck." + n, true), true);
    }
    static MethodInfo M(string n)
    {
        return AJ.GetMethods(FL).First(m => m.Name == n);
    }
    static string PACKD = string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CHECK_PACK"))
                              ? (GAME + "Mods/2game_jp_local")
                              : Environment.GetEnvironmentVariable("CHECK_PACK");
    static string OD = Environment.GetEnvironmentVariable("CHECK_OUT") ?? "out";
    // ReloadAll と同じ順で読む. 同名の別版 (0Harmony, 0MultiplayerAPI など) が既にあるときは 既にある方を使って続ける (普通の .NET
    // では例外で残りのDLLが飛ばされるため)
    static void LoadAsm(object pack, Type MC)
    {
        var ah = G(pack, "assemblies");
        var la = (IList)G(ah, "loadedAssemblies");
        var gm = MC.GetMethods(FL).First(m => m.Name == "GetAllFilesForModPreserveOrder");
        Func<string, bool> ext = x => x.ToLower() == ".dll";
        var ps = gm.GetParameters();
        var ar = new object[ps.Length];
        ar[0] = pack;
        ar[1] = "Assemblies/";
        ar[2] = ext;
        foreach (var tu in (IEnumerable)gm.Invoke(null, ar))
        {
            var fi = (FileInfo)tu.GetType().GetProperty("Item2").GetValue(tu, null);
            Assembly asm = null;
            try
            {
                asm = Assembly.LoadFrom(fi.FullName);
            }
            catch (Exception e)
            {
                string nm = null;
                try
                {
                    nm = AssemblyName.GetAssemblyName(fi.FullName).Name;
                }
                catch
                {
                }
                asm = AppDomain.CurrentDomain.GetAssemblies().FirstOrDefault(x => x.GetName().Name == nm);
                W("ASMNOTE", (string)C(pack, MC, "get_PackageId"), fi.Name,
                  asm == null ? "読めない " + e.Message : "読み込み済みの " + asm.GetName().Version + " を使用");
                if (asm == null)
                    continue;
            }
            if ((bool)C(ah, ah.GetType(), "AssemblyIsUsable", asm) && !la.Contains(asm))
                la.Add(asm);
        }
    }
    public static bool NOPACK(object __0)
    {
        return __0 == null || __0.GetType().Name != "ModContentPack";
    }
    static void Flush(string f)
    {
        File.WriteAllLines(OUTD + "/" + OD + "/" + f, o, new UTF8Encoding(true));
        o.Clear();
    }
    // 導入処理 (InstallCore) と同じ引数で Merge を呼び, 出来たファイルを <OD>/mg/<ID> に書く. jobs: ID, packageId, 内蔵日本語の有無(1/0),
    // fileId>zip|fileId>zip...
    static void MergeJobs(string jobs, List<object> packs, Type MC, List<string> ids)
    {
        Fi(AJ, "FillOld").SetValue(null, true);
        M("BuildDefTypeMap").Invoke(null, null);
        try
        {
            M("NoteBootEnglish").Invoke(null, null);
            W("NOTE", "NoteBootEnglish ok");
        }
        catch (Exception e)
        {
            W("STEPFAIL", "NoteBootEnglish", (e.InnerException ?? e).ToString());
        }
        string mgd = OUTD + "/" + OD + "/mg";
        if (Directory.Exists(mgd))
            Directory.Delete(mgd, true);
        var az = new Dictionary<string, object>();
        foreach (var l in File.ReadAllLines(jobs).Where(x => x.Trim() != "").Select(x => x.TrimStart('\uFEFF').Split('\t')))
            try
            {
                MergeOne(l, mgd, packs, MC, ids);
            }
            catch (Exception e)
            {
                var i = e;
                while (i.InnerException != null)
                    i = i.InnerException;
                W("STEPFAIL", "merge " + l[0], i.ToString());
            }
    }
    static void MergeOne(string[] l, string mgd, List<object> packs, Type MC, List<string> ids)
    {
        string id = l[0];
        var pk = packs.FirstOrDefault(p => ((string)C(p, MC, "get_PackageId")).Replace("_steam", "") == l[1].ToLower());
        if (pk == null)
        {
            W("MGFAIL", id, "有効なMODに無い");
            return;
        }
        Action<object, string, object> S = (x, n, v) => Fi(x.GetType(), n).SetValue(x, v);
        var ci = StringComparer.OrdinalIgnoreCase;
        var t = NT("AjTarget");
        var tt = t.GetType();
        string root = Path.GetFullPath((string)C(pk, MC, "get_RootDir"));
        S(t, "Id", id);
        S(t, "Name", (string)C(pk, MC, "get_Name"));
        S(t, "PackageId", l[1]);
        S(t, "RootDir", root);
        S(t, "Active", true);
        S(t, "MayReqActive", new HashSet<string>(ids, ci));
        S(t, "MayReqSelf", new HashSet<string>(ci));
        var ln = new HashSet<string>(StringComparer.Ordinal);
        S(t, "LoadedNamed", ln);
        var folders = (IList)Activator.CreateInstance(Fi(tt, "Folders").FieldType);
        S(t, "Folders", folders);
        S(t, "CondDefs", Activator.CreateInstance(Fi(tt, "CondDefs").FieldType));
        foreach (var fo in (List<string>)G(pk, "foldersToLoadDescendingOrder"))
        {
            var f = NT("AjFolder");
            var rel = Path.GetFullPath(fo).Substring(root.Length).Trim('\\').Replace('\\', '/');
            S(f, "Rel", rel);
            ln.Add(rel);
            folders.Add(f);
        }
        var mm = M("Merge");
        var pin = mm.GetParameters();
        var list = (IList)Activator.CreateInstance(pin[0].ParameterType);
        int no = 0;
        foreach (var z in l[3].Split('|'))
        {
            int gt = z.IndexOf('>');
            int fid = int.Parse(z.Substring(0, gt));
            string zp = z.Substring(gt + 1);
            object d = null, plan = null;
            string how = "", why = "";
            try
            {
                d = M("AnalyzeZip").Invoke(null, new object[] { fid, zp });
                var la = new object[] { d, t, "", "" };
                plan = M("LfResolve").Invoke(null, la);
                how = "LfResolve";
                why = la[2] + " " + la[3];
                if (plan == null)
                {
                    plan = M("ResolveRoots").Invoke(null, new object[] { d, t });
                    how = "ResolveRoots";
                }
            }
            catch (Exception e)
            {
                why = (e.InnerException ?? e).Message;
            }
            if (plan == null)
            {
                W("MGSRC", id, no.ToString(), fid.ToString(), "使えない", why);
                if (no == 0)
                {
                    W("MGFAIL", id, "新しいZIPの置き場所が決まらない: " + why);
                    return;
                }
                no++;
                continue;
            }
            var s = NT("AjSource");
            S(s, "File", NT("AjServerFile"));
            S(G(s, "File"), "FileId", fid);
            S(s, "A", d);
            S(s, "Roots", G(plan, "Base"));
            S(s, "Conds", G(plan, "Conds"));
            S(s, "Lf", G(plan, "Lf"));
            list.Add(s);
            W("MGSRC", id, no.ToString(), fid.ToString(), how,
              string.Join(",",
                          ((IEnumerable)G(plan, "Base"))
                              .Cast<object>()
                              .Select(x => string.Join("/", ((IList)G(d, "Roots")) [(int)x]
                                                                .GetType()
                                                                .GetFields(FL)
                                                                .Where(f => f.FieldType == typeof(string))
                                                                .Select(f => f.Name + "=" + f.GetValue(((IList)G(d, "Roots"))[(int)x]))))));
            no++;
        }
        var item = NT("AjItem");
        S(item, "T", t);
        S(item, "Sources", list);
        bool bi = l[2] == "1";
        S(item, "BuiltIn", bi);
        if (Directory.Exists(PACKD + "/" + id))
        {
            var en = NT("AjEntry");
            S(en, "Id", id);
            S(en, "Mode", "pack");
            S(item, "Installed", en);
        }
        var pc = M("PathCheckFor").Invoke(null, new[] { t });
        object b = bi ? M("BuiltInKeys").Invoke(null, new[] { t }) : null;
        HashSet<string> ex = null, all = null;
        if (b != null)
        {
            ex = new HashSet<string>((IEnumerable<string>)G(b, "FullList"), StringComparer.Ordinal);
            all = (HashSet<string>)G(b, "All");
        }
        var os = M("OldScopeFor").Invoke(null, new[] { t, pc });
        var ma = new object[] { list,
                                M("LoadedSet").Invoke(null, new[] { t }),
                                ex,
                                all,
                                M("OldItemFilter").Invoke(null, new[] { t }),
                                pc,
                                b == null ? null : M("BuiltInPlaces").Invoke(null, new object[] { b, pc, true }),
                                M("ClashGuardFor").Invoke(null, new object[] { item, null }),
                                os };
        var mg = mm.Invoke(null, ma);
        W("MGNOTE", id, "PathCheck=" + (pc == null ? "null" : "on"), "OldScope=" + (os == null ? "null" : "on"), "BuiltIn=" + l[2],
          "Guard=" + (ma[7] == null ? "null" : "on"));
        foreach (var n in new[] { "SameAsEn", "Broken", "Repaired", "ListClash", "LoadedClash", "RemappedKeys", "VerbLinkKeys",
                                  "RenamedKeys", "SameFieldKeys", "ExcludedKeys", "ObsoleteKeys", "OldKeyedOtherKeys", "OldDefOtherKeys",
                                  "OldUnwrittenKeys" })
        {
            var f = Fi(mg.GetType(), n);
            if (f == null)
                continue;
            var v = f.GetValue(mg);
            if (v is int)
                W("MGCOUNT", id, n, v.ToString());
            else if (v is IEnumerable && !(v is string))
            {
                var q = ((IEnumerable)v).Cast<object>().ToList();
                W("MGCOUNT", id, n, q.Count.ToString());
                foreach (var x in q)
                    W("MGKEY", id, n, x.ToString());
            }
        }
        var side = M("ScanModSide").Invoke(null, new[] { t });
        try
        {
            object hs = G(side, "BracketLabel");
            W("MGCOUNT", id, "FixLabelBrackets", Convert.ToString(M("FixLabelBrackets").Invoke(null, new[] { mg, hs })));
            W("MGCOUNT", id, "FixBlankValues", Convert.ToString(M("FixBlankValues").Invoke(null, new object[] { mg, 0, 0 })));
        }
        catch (Exception e)
        {
            W("STEPFAIL", "fix " + id, (e.InnerException ?? e).ToString());
        }
        Action<string, string, object> wr = (sub, tag, fs) =>
        {
            var dir = Path.GetFullPath(mgd + "/" + id + sub + "/Languages/Japanese");
            Directory.CreateDirectory(dir);
            M("WritePackFiles").Invoke(null, new object[] { fs, dir, tag, id, new HashSet<string>(ci), 0 });
        };
        wr("", id, G(mg, "Files"));
        var cf = (IDictionary)G(mg, "CondFiles");
        int kc = 0, kf = 0;
        var lfs = list.Cast<object>().Select(s => (IDictionary)G(s, "Lf")).Where(x => x != null).ToList();
        foreach (string key in (IEnumerable)M("LfOrderKeys").Invoke(null, new object[] { cf.Keys.Cast<string>().ToList(), list }))
        {
            bool on = false, lf = false;
            foreach (var m in lfs)
                if (m.Contains(key))
                {
                    lf = true;
                    on = (bool)M("LfCondOn").Invoke(null, new object[] { G(m[key], "Cond"), G(t, "MayReqActive") });
                    break;
                }
            if (!lf)
                on = ln.Contains(key);
            bool fb = key.StartsWith("*lf*a=;l=;n=") && key.Length > 12;
            string cn = fb ? "f" + kf++ : "c" + kc++;
            W("MGCOND", id, cn, key, on ? "1" : "0");
            wr("/" + cn, id + "_" + cn, cf[key]);
        }
        W("MGOK", id);
    }

    public static int Main(string[] a)
    {
        AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
        {
            var nm = new AssemblyName(e.Name).Name;
            foreach (var x in AppDomain.CurrentDomain.GetAssemblies())
                if (x.GetName().Name == nm)
                    return x;
            if (nm.StartsWith("UnityEngine") || nm == "Assembly-CSharp-firstpass")
            {
                foreach (var x in AppDomain.CurrentDomain.GetAssemblies())
                    if (x.GetName().Name == "UnityStubs")
                        return x;
            }
            var gp = GAME + nm + ".dll";
            if (File.Exists(gp))
                return Assembly.LoadFrom(gp);
            return null;
        };
        ver = "1.7";
        OUTD = a[0];
        Directory.CreateDirectory(OUTD + "/" + OD);
        string sand = Path.GetFullPath(OUTD + "/sandbox/" + OD);
        Directory.CreateDirectory(sand + "/Mods");
        Directory.CreateDirectory(sand + "/Save");
        foreach (var p in new[] { "UnityStubs.dll", "Waylith.UnityCompat.dll", "Assembly-CSharp.dll" })
        {
            var x = Assembly.LoadFrom(GAME + p);
            if (p == "Assembly-CSharp.dll")
                game = x;
        }
        SS("Verse.GenFilePaths", "saveDataPath", Path.Combine(sand, "Save"));
        SS("Verse.GenFilePaths", "modsFolderPath", Path.Combine(sand, "Mods"));
        SS("Verse.GenFilePaths", "officialModsFolderPath", GAME + "Data");
        if ((string)CS("Verse.GenFilePaths", "get_SaveDataFolderPath") != Path.Combine(sand, "Save"))
            throw new Exception("sandbox not effective");
        var hasm = Assembly.LoadFrom(Environment.GetEnvironmentVariable("CHECK_HARMONY"));
        var HT = hasm.GetType("HarmonyLib.Harmony");
        var HM = hasm.GetType("HarmonyLib.HarmonyMethod");
        var h = Activator.CreateInstance(HT, "jp.precheck");
        var patch = HT.GetMethods().First(m => m.Name == "Patch");
        Action<MethodBase, string> pre = (m, n) =>
        {
            var ar = new object[patch.GetParameters().Length];
            ar[0] = m;
            ar[1] = Activator.CreateInstance(HM, typeof(Program).GetMethod(n, FL));
            patch.Invoke(h, ar);
        };
        foreach (var m in T("Verse.Log").GetMethods(FL))
        {
            if (m.Name == "Error" || m.Name == "ErrorOnce")
                pre(m, "PE");
            else if (m.Name == "Warning" || m.Name == "WarningOnce")
                pre(m, "PW");
            else if (m.Name == "Message")
                pre(m, "PM");
        }
        var VC = game.GetType("RimWorld.VersionControl") ?? T("Verse.VersionControl");
        pre(VC.GetMethod("get_CurrentVersionString", FL), "VS");
        pre(VC.GetMethod("get_CurrentVersionStringWithoutBuild", FL), "VB");
        pre(VC.GetMethod("get_CurrentVersion", FL), "VV");
        {
            var pdT = T("Verse.PrefsData");
            object pd;
            try
            {
                pd = Activator.CreateInstance(pdT);
            }
            catch
            {
                pd = System.Runtime.Serialization.FormatterServices.GetUninitializedObject(pdT);
            }
            SS("Verse.Prefs", "data", pd);
        }
        {
            var q = T("Verse.LongEventHandler").GetNestedType("QueuedLongEvent", FL);
            var ev = System.Runtime.Serialization.FormatterServices.GetUninitializedObject(q);
            SS("Verse.LongEventHandler", "currentEvent", ev);
        }
        pre(T("Verse.ThingDefCountClass").GetMethod("GetHashCode", FL | BindingFlags.DeclaredOnly), "HC");
        foreach (var m in T("Verse.LoadedLanguage").GetMethods(FL | BindingFlags.DeclaredOnly))
            if (m.Name == "LoadFromFile_DefInject" || m.Name == "LoadFromFile_Keyed")
                pre(m, "LFR");
        pre(T("Verse.ModAssemblyHandler").GetMethod("AssemblyIsUsable", FL), "AU");
        pre(T("Verse.GenTypes").GetMethod("get_AllTypes", FL), "AT");
        pre(T("Verse.DefInjectionUtility").GetMethod("ForEachPossibleDefInjectionInDefRecursive", FL), "NOPACK");
        var ml =
            File.ReadAllLines(OUTD + "/" + (a.Length > 1 ? a[1] : "modlist.tsv")).Where(l => l != "").Select(l => l.Split('\t')).ToList();
        var ids = ml.Select(l => l[0]).ToList();
        var MM = T("Verse.ModMetaData");
        var MC = T("Verse.ModContentPack");
        Step("modlist", () =>
                        {
                            System.Runtime.CompilerServices.RuntimeHelpers.RunClassConstructor(T("Verse.ModLister").TypeHandle);
                            foreach (var l in ml)
                            {
                                if (l[1].StartsWith(GAME + "Data/"))
                                    continue;
                                var md = Activator.CreateInstance(MM, FL, null, new object[] { Path.GetFullPath(l[1]), false }, null);
                                if (!(bool)CS("Verse.ModLister", "TryAddMod", md))
                                    W("STEPFAIL", "TryAddMod", l[1]);
                            }
                            System.Runtime.CompilerServices.RuntimeHelpers.RunClassConstructor(T("Verse.ModsConfig").TypeHandle);
                            var act = (List<string>)G(GS("Verse.ModsConfig", "data"), "activeMods");
                            act.Clear();
                            act.AddRange(ids);
                            CS("Verse.ModsConfig", "RecacheActiveMods");
                            SS("Verse.ModsConfig", "activeModsInLoadOrderCachedDirty", true);
                            CS("Verse.LoadedModManager", "InitializeMods");
                        });
        var packs = ((IEnumerable)CS("Verse.LoadedModManager", "get_RunningModsListForReading")).Cast<object>().ToList();
        int pi = 0;
        foreach (var p in packs)
        {
            var pid = (string)C(p, MC, "get_PackageId");
            if (((List<string>)G(p, "foldersToLoadDescendingOrder") ?? new List<string>()).Count == 0)
                C(p, MC, "InitLoadFolders");
            W("PACK", pid, string.Join(" | ", (List<string>)G(p, "foldersToLoadDescendingOrder")));
            if (pi >= ids.Count || ids[pi] != pid)
                W("STEPFAIL", "order", pi.ToString(), pid);
            pi++;
        }
        W("COUNT", "packs", packs.Count.ToString());
        Step("assemblies",
             () =>
             {
                 foreach (var p in packs)
                     try
                     {
                         LoadAsm(p, MC);
                     }
                     catch (Exception e)
                     {
                         var i = e;
                         while (i.InnerException != null)
                             i = i.InnerException;
                         W("STEPFAIL", "asm " + (string)C(p, MC, "get_PackageId"), i.ToString());
                     }
                 CS("Verse.GenTypes", "ClearCache");
                 foreach (var p in packs)
                     W("ASM", (string)C(p, MC, "get_PackageId"),
                       string.Join(
                           ",", ((IEnumerable)G(G(p, "assemblies"), "loadedAssemblies")).Cast<Assembly>().Select(x => x.GetName().Name)));
             });
        XmlDocument doc = null;
        object xmls = null;
        object lookup = Activator.CreateInstance(typeof(Dictionary<, >).MakeGenericType(typeof(XmlNode), T("Verse.LoadableXmlAsset")));
        var LM = "Verse.LoadedModManager";
        {
            Type ph = AppDomain.CurrentDomain.GetAssemblies()
                          .Where(x => x.GetName().Name == "Vehicles")
                          .Select(x => x.GetType("Vehicles.ParsingHelper", false))
                          .FirstOrDefault();
            if (ph != null)
                Step("VehicleInit", () =>
                                    {
                                        System.Runtime.CompilerServices.RuntimeHelpers.RunClassConstructor(ph.TypeHandle);
                                        var ff = ph.Assembly.GetType("Vehicles.Config.FeatureFlags", true);
                                        var im = ff.GetMethod("InitDefault", FL);
                                        var fv = im.Invoke(null, null);
                                        var VM = ph.Assembly.GetType("Vehicles.VehicleMod", true);
                                        var vm = System.Runtime.Serialization.FormatterServices.GetUninitializedObject(VM);
                                        Fi(VM, "features").SetValue(vm, fv);
                                        Fi(VM, "mod").SetValue(null, vm);
                                        var sp = AppDomain.CurrentDomain.GetAssemblies()
                                                     .First(x => x.GetName().Name == "SmashTools")
                                                     .GetType("SmashTools.Xml.XmlParseHelper", true);
                                        var rp = sp.GetMethod("RegisterParseTypes", FL);
                                        if (rp.IsStatic)
                                            rp.Invoke(null, new object[rp.GetParameters().Length]);
                                    });
        }
        {
            var vef = AppDomain.CurrentDomain.GetAssemblies().FirstOrDefault(x => x.GetName().Name == "VEF");
            if (vef != null)
                foreach (var q in new[] { "VEF.Hediffs.ShieldsSystem::ApplyDrawPatches", "VEF.Hediffs.ShieldsSystem::ApplyShieldPatches",
                                          "VEF.Sounds.ForcedMusicManager::ApplyPatches" })
                {
                    var p = q.Split(new[] { "::" }, StringSplitOptions.None);
                    var vt = vef.GetType(p[0], false);
                    var vm = vt == null ? null : vt.GetMethod(p[1], FL);
                    if (vm != null)
                        pre(vm, "SKIP");
                }
        }
        Step("LoadModXML", () =>
                           { xmls = CS(LM, "LoadModXML", false); });
        Step("Combine", () =>
                        { doc = (XmlDocument)CS(LM, "CombineIntoUnifiedXML", xmls, lookup); });
        Step("TKeyParse", () =>
                          {
                              CS("Verse.TKeySystem", "Clear");
                              CS("Verse.TKeySystem", "Parse", doc);
                          });
        Step("ErrorCheckPatches", () => CS(LM, "ErrorCheckPatches"));
        Step("ApplyPatches", () => CS(LM, "ApplyPatches", doc, lookup));
        Step("SaveDoc", () => doc.Save(OUTD + "/" + OD + "/patched.xml"));
        Step("ParseAndProcessXML", () => CS(LM, "ParseAndProcessXML", doc, lookup, false));
        var DT = T("Verse.Def");
        var DB = T("Verse.DefDatabase`1");
        List<Type> defTypes = null;
        Step("AddAllInMods", () =>
                             {
                                 defTypes = ((IEnumerable)CS("Verse.GenTypes", "AllSubclasses", DT)).Cast<Type>().ToList();
                                 foreach (var t in defTypes)
                                     try
                                     {
                                         DB.MakeGenericType(t).GetMethod("AddAllInMods", FL).Invoke(null, null);
                                     }
                                     catch (Exception e)
                                     {
                                         var i = e;
                                         while (i.InnerException != null)
                                             i = i.InnerException;
                                         W("STEPFAIL", "add " + t.FullName, i.ToString());
                                     }
                             });
        var fm = Enum.Parse(T("Verse.FailMode"), "Silent");
        Step("CrossRefs", () => CS("Verse.DirectXmlCrossRefLoader", "ResolveAllWantedCrossReferences", fm));
        Step("DefOf", () =>
                      {
                          SS("RimWorld.DefOfHelper", "bindingNow", true);
                          SS("RimWorld.DefOfHelper", "earlyTry", true);
                          foreach (var t in ((IEnumerable)T("Verse.GenTypes")
                                                 .GetMethods(FL)
                                                 .First(m => m.Name == "AllTypesWithAttribute" && m.IsGenericMethodDefinition)
                                                 .MakeGenericMethod(T("RimWorld.DefOf"))
                                                 .Invoke(null, null))
                                       .Cast<Type>()
                                       .ToList())
                              try
                              {
                                  CS("RimWorld.DefOfHelper", "BindDefsFor", t);
                              }
                              catch (Exception e)
                              {
                                  var i = e;
                                  while (i.InnerException != null)
                                      i = i.InnerException;
                                  W("DEFOFFAIL", t.FullName, i.Message);
                              }
                          SS("RimWorld.DefOfHelper", "bindingNow", false);
                      });
        Step("TKeyBuild", () => CS("Verse.TKeySystem", "BuildMappings"));
        var trT = T("Verse.DefInjectionUtility").GetNestedType("PossibleDefInjectionTraverser", FL);
        var tr = Delegate.CreateDelegate(trT, typeof(Program).GetMethod("Trav", FL));
        Flush("log1.tsv");
        Step("Possible",
             () =>
             {
                 var seen = new HashSet<object>();
                 foreach (var t in defTypes)
                     foreach (var d in ((IEnumerable)C(null, DB.MakeGenericType(t), "get_AllDefsListForReading")).Cast<object>().ToList())
                     {
                         if (d.GetType() != t || !seen.Add(d))
                             continue;
                         curType = t.FullName;
                         try
                         {
                             CS("Verse.DefInjectionUtility", "ForEachPossibleDefInjectionInDef", d, tr);
                         }
                         catch (Exception e)
                         {
                             var i = e;
                             while (i.InnerException != null)
                                 i = i.InnerException;
                             log.Add("Possible\tTRAV\t" + t.FullName + "." + G(d, "defName") + " " + i.Message);
                         }
                     }
             });
        {
            var keep = o;
            o = new List<string>();
            foreach (var t in defTypes)
                foreach (var d in ((IEnumerable)C(null, DB.MakeGenericType(t), "get_AllDefsListForReading")).Cast<object>())
                    if (d.GetType() == t)
                    {
                        var mp = G(d, "modContentPack");
                        W("DEF", t.FullName, (string)G(d, "defName"), mp == null ? "" : (string)C(mp, MC, "get_PackageId"));
                    }
            foreach (var p in poss)
            {
                var mp = G(p.def, "modContentPack");
                var pid = mp == null ? "" : (string)C(mp, MC, "get_PackageId");
                if (p.list == null)
                    W("ENG", p.type, p.norm, p.sug, p.allowed ? "1" : "0", p.full ? "1" : "0", p.owner + "." + p.field, pid, "s", p.val);
                else
                    W("ENG", p.type, p.norm, p.sug, p.allowed ? "1" : "0", p.full ? "1" : "0", p.owner + "." + p.field, pid,
                      "l" + p.list.Count, string.Join("\u0001", p.list.Select(x => x ?? "")));
            }
            Flush("eng.tsv");
            o = keep;
        }
        var LT = T("Verse.LoadedLanguage");
        var PT = T("Verse.DefInjectionPackage");
        var lang = Activator.CreateInstance(LT, FL, null, new object[] { "Japanese (日本語)" }, null);
        Fi(LT, "info").SetValue(lang, Activator.CreateInstance(T("Verse.LanguageInfo")));
        Fi(LT, "workerInt")
            .SetValue(lang, Activator.CreateInstance(game.GetType("Verse.LanguageWorker_Japanese") ?? T("Verse.LanguageWorker_Default")));
        var eng = Activator.CreateInstance(LT, FL, null, new object[] { "English" }, null);
        Fi(LT, "info").SetValue(eng, Activator.CreateInstance(T("Verse.LanguageInfo")));
        Fi(LT, "workerInt").SetValue(eng, Activator.CreateInstance(T("Verse.LanguageWorker_English")));
        SS("Verse.LanguageDatabase", "activeLanguage", lang);
        SS("Verse.LanguageDatabase", "defaultLanguage", eng);
        {
            var wf = Environment.GetEnvironmentVariable("CHECK_WAIT");
            if (!string.IsNullOrEmpty(wf))
                Step("WaitPack", () =>
                                 { // もう1つの模擬 (統合処理) が訳フォルダを作り終えるまで待ち, 訳フォルダの LoadFolders.xml だけ読み直す
                                     Console.WriteLine("waiting");
                                     var lim = DateTime.Now.AddMinutes(6);
                                     while (!File.Exists(wf))
                                     {
                                         if (DateTime.Now > lim)
                                             throw new Exception("wait timeout");
                                         System.Threading.Thread.Sleep(200);
                                     }
                                     if (File.ReadAllText(wf).StartsWith("stop"))
                                     {
                                         Console.WriteLine("stopped");
                                         Environment.Exit(3);
                                     }
                                     var p = packs.First(x => ((string)C(x, MC, "get_PackageId")).StartsWith("twogameinfo.jplocal"));
                                     var pr = Path.GetFullPath((string)C(p, MC, "get_RootDir"));
                                     var md = CS("Verse.ModLister", "GetModWithIdentifier", (string)C(p, MC, "get_PackageId"), false);
                                     var nm = Activator.CreateInstance(MM, FL, null, new object[] { pr, false }, null);
                                     Fi(MM, "loadFolders").SetValue(md, G(nm, "loadFolders"));
                                     C(p, MC, "InitLoadFolders");
                                     W("PACK", (string)C(p, MC, "get_PackageId"),
                                       string.Join(" | ", (List<string>)G(p, "foldersToLoadDescendingOrder")));
                                     var keep = o;
                                     o = new List<string>();
                                     o.Add(keep[keep.Count - 1]);
                                     Flush("log1b.tsv");
                                     o = keep;
                                 });
        }
        Step("LoadEnglish", () => C(eng, LT, "LoadData"));
        int nEn = lfr.Count;
        Step("LoadData", () => C(lang, LT, "LoadData"));
        W("COUNT", "langFiles", (lfr.Count - nEn).ToString());
        foreach (var e in (IEnumerable)G(lang, "loadErrors"))
            W("LANGERR", e.ToString());
        foreach (var e in (IEnumerable)G(eng, "loadErrors"))
            W("ENGERR", e.ToString());
        foreach (var p in (IEnumerable)G(lang, "defInjections"))
            foreach (var e in (IEnumerable)G(p, "loadErrors"))
                W("INJERR", "load", ((Type)G(p, "defType")).FullName, e.ToString());
        Step("InjectBefore", () => C(lang, LT, "InjectIntoData_BeforeImpliedDefs"));
        Step("ColoredText", () => CS("Verse.ColoredText", "ResetStaticData"));
        Step("ImpliedPre", () => CS("RimWorld.DefGenerator", "GenerateImpliedDefs_PreResolve", false));
        Step("CrossRefs2", () => CS("Verse.DirectXmlCrossRefLoader", "ResolveAllWantedCrossReferences", fm));
        Step("ImpliedPost", () => CS("RimWorld.DefGenerator", "GenerateImpliedDefs_PostResolve", false));
        Step("ThinkTrees",
             () =>
             { // 実物は AfterImpliedDefs の前に ResolveAllReferences があり 思考ツリーの Subtree の中身が入る. ここだけ再現する
                 foreach (var d in ((IEnumerable)C(null, DB.MakeGenericType(T("Verse.ThinkTreeDef")), "get_AllDefsListForReading"))
                              .Cast<object>()
                              .ToList())
                 {
                     var tr0 = G(d, "thinkRoot");
                     if (tr0 == null)
                         continue;
                     try
                     {
                         C(tr0, T("Verse.AI.ThinkNode"), "ResolveSubnodesAndRecur");
                     }
                     catch (Exception e)
                     {
                         var i = e;
                         while (i.InnerException != null)
                             i = i.InnerException;
                         W("THINKFAIL", (string)G(d, "defName"), i.Message);
                     }
                 }
             });
        Step("InjectAfter", () => C(lang, LT, "InjectIntoData_AfterImpliedDefs"));
        foreach (var p in (IEnumerable)G(lang, "defInjections"))
            foreach (var e in (IEnumerable)G(p, "loadErrors"))
                W("INJERR", "all", ((Type)G(p, "defType")).FullName, e.ToString());
        {
            var keep = o;
            o = new List<string>();
            foreach (var p in (IEnumerable)G(lang, "defInjections"))
                foreach (DictionaryEntry e in (IDictionary)G(p, "injections"))
                {
                    var v = e.Value;
                    var fl = G(v, "fullListInjection") as List<string>;
                    var rl = G(v, "replacedList") as IEnumerable;
                    W("INJ", ((Type)G(p, "defType")).FullName, (string)e.Key, (string)G(v, "nonBackCompatiblePath"),
                      (string)G(v, "normalizedPath"), (string)G(v, "suggestedPath"), (bool)G(v, "injected") ? "1" : "0",
                      (string)G(v, "fileSource"), fl == null ? "s" : "l",
                      fl == null ? (string)G(v, "injection") : string.Join("\u0001", fl),
                      fl == null ? (string)G(v, "replacedString") : (rl == null ? "" : string.Join("\u0001", rl.Cast<object>())));
                }
            Flush("inj.tsv");
            foreach (var L in new[] { lang, eng })
                foreach (DictionaryEntry q in (IDictionary)G(L, "keyedReplacements"))
                    W(L == lang ? "JP" : "EN", q.Key.ToString(), (string)G(q.Value, "value"),
                      ((string)G(q.Value, "fileSourceFullPath") ?? "").Replace('\\', '/'));
            Flush("keyed.tsv");
            foreach (var x in lfr.Skip(nEn))
                W(x);
            Flush("files.tsv");
            o = keep;
        }
        // 連携ツールの判定関数をそのまま呼ぶ
        Step("Classify",
             () =>
             {
                 plug = Assembly.LoadFrom(Environment.GetEnvironmentVariable("CHECK_TOOL"));
                 AJ = plug.GetType("TwoGameJpCheck.AutoJp", true);
                 Fi(AJ, "PackDir").SetValue(null, Path.GetFullPath(PACKD));
                 Fi(AJ, "GameVer").SetValue(null, ver);
                 var cache = NT("AjApplyCache");
                 foreach (var l in File.ReadAllLines(PACKD + "/2game_jp_manifest.tsv").Where(x => !x.StartsWith("#")).Skip(1))
                 {
                     var c = l.Split('\t');
                     if (c.Length < 10 || c[1] != "pack")
                     {
                         W("SKIPENTRY", l);
                         continue;
                     }
                     var en = NT("AjEntry");
                     foreach (var kv in new Dictionary<string, int> {
                                  { "Id", 0 }, { "Mode", 1 }, { "PackageId", 5 }, { "Root", 6 }, { "Roots", 7 }, { "Written", 8 }
                              })
                         Fi(en.GetType(), kv.Key).SetValue(en, c[kv.Value]);
                     var r = M("ClassifyApplied").Invoke(null, new object[] { en, lang, 1000000, cache });
                     W(new[] { "CLS", c[0], c[5] }
                           .Concat(new[] { "KOk", "KAll", "DOk", "DAll", "Lost", "LostSame", "NotInMod", "NotRead", "Broken" }.Select(
                               n => G(r, n).ToString()))
                           .Concat(new[] { c[9] })
                           .ToArray());
                     foreach (var n in new[] { "LostSamples", "NotReadSamples", "BrokenSamples" })
                         foreach (var x in (List<string>)G(r, n))
                             W("SMP", c[0], n, x);
                 }
             });
        {
            var jf = Environment.GetEnvironmentVariable("CHECK_JOBS");
            if (!string.IsNullOrEmpty(jf))
                Step("Merge", () => MergeJobs(jf, packs, MC, ids));
        }
        foreach (var l in log.GroupBy(x => x).Select(g => g.Key + (g.Count() > 1 ? "\tx" + g.Count() : "")))
            o.Add("LOG\t" + l.Replace("\r", "").Replace("\n", "\\n"));
        Flush("log2.tsv");
        Console.WriteLine("done");
        return 0;
    }
}
