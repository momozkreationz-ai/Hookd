import 'package:flutter/material.dart';
import 'api_client.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = await HookdApi.create();
  runApp(HookdApp(api: api));
}

class HookdApp extends StatelessWidget {
  const HookdApp({super.key, required this.api});
  final HookdApi api;
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Hookd',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      brightness: Brightness.dark,
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF3B82F6), brightness: Brightness.dark),
      scaffoldBackgroundColor: const Color(0xFF090E18),
      useMaterial3: true,
    ),
    home: HookdHome(api: api),
  );
}

class HookdHome extends StatefulWidget {
  const HookdHome({super.key, required this.api});
  final HookdApi api;
  @override
  State<HookdHome> createState() => _HookdHomeState();
}

class _HookdHomeState extends State<HookdHome> {
  final email = TextEditingController();
  final password = TextEditingController();
  final code = TextEditingController();
  final recoveryCode = TextEditingController();
  final idea = TextEditingController();
  bool busy = false;
  String? error;
  String? challengeToken;
  String? setupToken;
  String? setupSecret;
  List<dynamic> workspaces = [];
  String? workspaceId;
  List<dynamic> platforms = [];
  List<dynamic> accounts = [];
  List<dynamic> media = [];
  List<dynamic> savedItems = [];
  List<dynamic> analysisHistory = [];
  Map<String, dynamic>? ideaResult;

  bool get canManageWorkspace {
    final active = workspaces.where((w) => w['id'].toString() == workspaceId).toList();
    return active.isNotEmpty && active.first['role'] != 'VIEWER';
  }

  Future<void> run(Future<void> Function() action) async {
    setState(() { busy = true; error = null; });
    try { await action(); } catch (e) { if (mounted) setState(() => error = e.toString().replaceFirst('Exception: ', '')); }
    if (mounted) setState(() => busy = false);
  }

  Future<void> signIn() => run(() async {
    final result = await widget.api.login(email.text.trim(), password.text);
    if (result['mfaRequired'] == true) {
      challengeToken = result['mfaChallengeToken'] as String?;
      return;
    }
    if (result['mfaSetupRequired'] == true) {
      setupToken = result['mfaSetupToken'] as String?;
      final setup = await widget.api.beginRequiredMfa(setupToken!);
      setupSecret = setup['secret'] as String?;
      return;
    }
    await accept(result);
  });

  Future<void> verify() => run(() async {
    if (challengeToken != null) {
      final result = await widget.api.verifyMfa(challengeToken!, code.text.trim(), recoveryCode: recoveryCode.text.trim());
      challengeToken = null;
      await accept(result);
    } else if (setupToken != null) {
      final result = await widget.api.confirmRequiredMfa(setupToken!, code.text.trim());
      setupToken = null;
      setupSecret = null;
      await accept(result);
    }
  });

  Future<void> accept(Map<String, dynamic> result) async {
    await widget.api.acceptSession(result);
    workspaces = (result['workspaces'] as List<dynamic>? ?? []);
    if (workspaces.isNotEmpty) {
      workspaceId = workspaces.first['id']?.toString();
      await loadWorkspace();
    }
    if (mounted) setState(() {});
  }

  Future<void> loadWorkspace() async {
    if (workspaceId == null) return;
    final results = await Future.wait([
      widget.api.platforms(workspaceId!),
      widget.api.accounts(workspaceId!),
      widget.api.media(workspaceId!),
    ]);
    platforms = results[0] as List<dynamic>;
    accounts = results[1] as List<dynamic>;
    final response = results[2] as Map<String, dynamic>;
    media = response['items'] as List<dynamic>? ?? [];
    savedItems = await widget.api.savedItems(workspaceId!).catchError((_) => <dynamic>[]);
    analysisHistory = await widget.api.analysisHistory(workspaceId!).catchError((_) => <dynamic>[]);
    ideaResult = null;
  }

  Future<void> refresh() => run(loadWorkspace);

  Future<void> signOut() => run(() async {
    await widget.api.logout();
    workspaces = []; workspaceId = null; platforms = []; accounts = []; media = [];
    challengeToken = null; setupToken = null; setupSecret = null; recoveryCode.clear(); code.clear(); savedItems = []; analysisHistory = []; ideaResult = null;
  });

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      run(() async {
        final restored = await widget.api.restoreSession();
        if (restored == null) return;
        workspaces = restored['workspaces'] as List<dynamic>;
        if (workspaces.isNotEmpty) { workspaceId = workspaces.first['id'].toString(); await loadWorkspace(); }
      });
    });
  }
  @override
  void dispose() { email.dispose(); password.dispose(); code.dispose(); recoveryCode.dispose(); idea.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final authenticated = workspaces.isNotEmpty;
    return Scaffold(
      appBar: AppBar(
        title: const Text('hookd', style: TextStyle(fontWeight: FontWeight.w800, letterSpacing: 1.4)),
        actions: [
          if (authenticated) IconButton(onPressed: busy ? null : refresh, icon: const Icon(Icons.refresh)),
          if (authenticated) IconButton(onPressed: busy ? null : signOut, icon: const Icon(Icons.logout)),
        ],
      ),
      body: SafeArea(child: busy
        ? const Center(child: CircularProgressIndicator())
        : authenticated ? dashboard() : login()),
    );
  }

  Widget login() => Center(
    child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 440),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Icon(Icons.insights_rounded, size: 54, color: Color(0xFF60A5FA)),
          const SizedBox(height: 18),
          Text(challengeToken != null ? 'Verify your identity' : setupToken != null ? 'Secure your account' : 'Your creator command center',
            style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          Text(setupSecret != null ? 'Add this secret to your authenticator app, then enter the six-digit code.' : 'Sign in to access your Hookd workspace and creator analytics.',
            style: const TextStyle(color: Colors.white70)),
          const SizedBox(height: 20),
          if (challengeToken == null && setupToken == null) ...[
            TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email', border: OutlineInputBorder())),
            const SizedBox(height: 12),
            TextField(controller: password, obscureText: true, decoration: const InputDecoration(labelText: 'Password', border: OutlineInputBorder())),
            const SizedBox(height: 16),
            FilledButton(onPressed: signIn, child: const Text('Sign in')),
          ] else ...[
            if (setupSecret != null) SelectableText('Authenticator secret: $setupSecret', style: const TextStyle(color: Color(0xFF93C5FD))),
            TextField(controller: code, keyboardType: TextInputType.number, maxLength: 6, onChanged: (_) { if (recoveryCode.text.isNotEmpty) recoveryCode.clear(); setState(() {}); }, decoration: const InputDecoration(labelText: 'Authenticator code', border: OutlineInputBorder())),
            if (challengeToken != null) TextField(controller: recoveryCode, onChanged: (_) { if (code.text.isNotEmpty) code.clear(); setState(() {}); }, decoration: const InputDecoration(labelText: 'Or use a recovery code', border: OutlineInputBorder())),
            FilledButton(onPressed: busy || (code.text.trim().isEmpty && recoveryCode.text.trim().isEmpty) ? null : verify, child: const Text('Verify and continue')),
          ],
          if (error != null) Padding(padding: const EdgeInsets.only(top: 16), child: Text(error!, style: const TextStyle(color: Colors.redAccent))),
        ]),
      ),
    ),
  );

  Widget dashboard() => RefreshIndicator(
    onRefresh: refresh,
    child: ListView(padding: const EdgeInsets.all(16), children: [
      Text('Workspace overview', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
      const SizedBox(height: 12),
      DropdownButtonFormField<String>(
        initialValue: workspaceId,
        decoration: const InputDecoration(labelText: 'Active workspace', border: OutlineInputBorder()),
        items: workspaces.map((w) => DropdownMenuItem(value: w['id'].toString(), child: Text(w['name'].toString()))).toList(),
        onChanged: (value) => run(() async { workspaceId = value; await loadWorkspace(); }),
      ),
      const SizedBox(height: 18),
      Text('Platforms', style: Theme.of(context).textTheme.titleLarge),
      const SizedBox(height: 8),
      ...platforms.map((p) => Card(child: ListTile(
        leading: const Icon(Icons.public),
        title: Text(p['displayName']?.toString() ?? p['platform']?.toString() ?? 'Platform'),
        subtitle: Text(p['explanation']?.toString() ?? ''),
        trailing: Text(p['state']?.toString() ?? 'UNKNOWN', style: const TextStyle(color: Color(0xFF93C5FD), fontSize: 11)),
      ))),
      const SizedBox(height: 14),
      Text('Connected accounts · ${accounts.length}', style: Theme.of(context).textTheme.titleLarge),
      ...accounts.map((a) => ListTile(
        contentPadding: EdgeInsets.zero,
        leading: const CircleAvatar(child: Icon(Icons.person_outline)),
        title: Text(a['displayName']?.toString() ?? a['username']?.toString() ?? 'Creator account'),
        subtitle: Text('${a['platform']} · ${a['username'] ?? ''}'),
      )),
      const SizedBox(height: 14),
      Text('Recent media · ${media.length}', style: Theme.of(context).textTheme.titleLarge),
      ...media.map((item) => Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(item['title']?.toString() ?? item['caption']?.toString() ?? 'Untitled media', maxLines: 2, overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 5),
            Text(item['platform']?.toString() ?? '', style: const TextStyle(color: Color(0xFF93C5FD))),
            const SizedBox(height: 10),
            Wrap(spacing: 12, runSpacing: 8, children: [
              metric(item, 'VIEWS'), metric(item, 'LIKES'), metric(item, 'COMMENTS'),
            ]),
            if (item['provenance'] != null) Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text("Source snapshot: ${item['provenance']['capturedAt']}", style: const TextStyle(fontSize: 11, color: Colors.white54)),
            ),
          ]),
        ),
      )),
      if (media.isEmpty) const Padding(padding: EdgeInsets.all(18), child: Text('No media synced yet. Connect an approved platform account and sync it to see creator content here.', textAlign: TextAlign.center)),
      const SizedBox(height: 18),
      Text('Creator research', style: Theme.of(context).textTheme.titleLarge),
      const SizedBox(height: 8),
      TextField(controller: idea, onChanged: (_) => setState(() {}), decoration: const InputDecoration(labelText: 'Describe a niche or content idea', border: OutlineInputBorder())),
      const SizedBox(height: 8),
      FilledButton(onPressed: busy || idea.text.trim().isEmpty ? null : () => run(() async { ideaResult = await widget.api.discoverIdea(workspaceId!, idea.text.trim()); }), child: const Text('Explore this idea')),
      if (ideaResult != null) Card(child: Padding(padding: const EdgeInsets.all(12), child: SelectableText(ideaResult.toString()))),
      const SizedBox(height: 18),
      Text('Saved workspace items · ${savedItems.length}', style: Theme.of(context).textTheme.titleLarge),
      ...savedItems.map((item) => ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.bookmark_outline), title: Text(item['title']?.toString() ?? 'Saved item'), subtitle: Text(item['itemType']?.toString() ?? ''))),
      if (savedItems.isEmpty) const Text('No saved ideas yet.', style: TextStyle(color: Colors.white54)),
      const SizedBox(height: 18),
      Text('Upload analysis history · ${analysisHistory.length}', style: Theme.of(context).textTheme.titleLarge),
      ...analysisHistory.take(10).map((item) => ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.video_library_outlined), title: Text(item['title']?.toString() ?? item['fileName']?.toString() ?? 'Video analysis'), subtitle: Text(item['status']?.toString() ?? 'Unknown status'))),
      if (analysisHistory.isEmpty) const Text('No upload analyses yet.', style: TextStyle(color: Colors.white54)),
      const SizedBox(height: 18),
      Text('Sync connected accounts', style: Theme.of(context).textTheme.titleLarge),
      ...accounts.map((a) => ListTile(contentPadding: EdgeInsets.zero, title: Text(a['displayName']?.toString() ?? a['username']?.toString() ?? 'Creator account'), subtitle: Text(a['platform']?.toString() ?? ''), trailing: canManageWorkspace ? IconButton(onPressed: busy ? null : () => run(() async { await widget.api.syncAccount(workspaceId!, a['id'].toString()); await loadWorkspace(); }), icon: const Icon(Icons.sync)) : null)),
    ]),
  );

  Widget metric(Map<String, dynamic> item, String name) {
    final metrics = item['metrics'] as Map<String, dynamic>? ?? {};
    final value = metrics[name] as Map<String, dynamic>?;
    final available = value != null && value['available'] == true;
    final displayValue = available ? value['value'].toString() : 'Unavailable';
    return Text('${name.toLowerCase()}: $displayValue',
      style: TextStyle(fontSize: 12, color: available ? Colors.white70 : Colors.white38));
  }
}
