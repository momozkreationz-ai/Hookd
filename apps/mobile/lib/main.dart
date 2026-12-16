import 'package:flutter/material.dart';
import 'api_client.dart';
import 'upload_intelligence_screen.dart';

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
  final interests = TextEditingController();
  final skills = TextEditingController();
  final audience = TextEditingController();
  final goals = TextEditingController();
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
  Map<String, dynamic>? growthSummary;
  Map<String, dynamic>? youtubeAudience;
  Map<String, dynamic>? youtubeEarnings;
  int growthWindowDays = 30;
  String earningsCurrency = 'UGX';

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
    await loadGrowth();
  }

  Future<void> loadGrowth() async {
    if (workspaceId == null) return;
    final results = await Future.wait<Map<String, dynamic>>([
      widget.api.growthSummary(workspaceId!, growthWindowDays).catchError((_) => <String, dynamic>{'status': 'UNAVAILABLE'}),
      widget.api.youtubeAudience(workspaceId!, growthWindowDays).catchError((_) => <String, dynamic>{'status': 'UNAVAILABLE', 'message': 'YouTube audience data could not be loaded.'}),
      widget.api.youtubeEarnings(workspaceId!, growthWindowDays, earningsCurrency).catchError((_) => <String, dynamic>{'status': 'UNAVAILABLE', 'message': 'YouTube earnings could not be loaded.'}),
    ]);
    growthSummary = results[0]; youtubeAudience = results[1]; youtubeEarnings = results[2];
  }

  Future<void> refresh() => run(loadWorkspace);

  Future<void> signOut() => run(() async {
    await widget.api.logout();
    workspaces = []; workspaceId = null; platforms = []; accounts = []; media = [];
    challengeToken = null; setupToken = null; setupSecret = null; recoveryCode.clear(); code.clear(); savedItems = []; analysisHistory = []; ideaResult = null; growthSummary = null; youtubeAudience = null; youtubeEarnings = null;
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
  void dispose() { email.dispose(); password.dispose(); code.dispose(); recoveryCode.dispose(); idea.dispose(); interests.dispose(); skills.dispose(); audience.dispose(); goals.dispose(); super.dispose(); }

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
      growthPanel(),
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
      TextField(controller: interests, decoration: const InputDecoration(labelText: 'Your interests', border: OutlineInputBorder())),
      const SizedBox(height: 8),
      TextField(controller: skills, decoration: const InputDecoration(labelText: 'Skills or experience', border: OutlineInputBorder())),
      const SizedBox(height: 8),
      TextField(controller: audience, decoration: const InputDecoration(labelText: 'Intended audience', border: OutlineInputBorder())),
      const SizedBox(height: 8),
      TextField(controller: goals, decoration: const InputDecoration(labelText: 'Creator goals', border: OutlineInputBorder())),
      const SizedBox(height: 8),
      FilledButton(onPressed: busy || idea.text.trim().isEmpty ? null : () => run(() async { ideaResult = await widget.api.discoverIdea(workspaceId!, idea.text.trim(), interests: interests.text.trim(), skills: skills.text.trim(), audience: audience.text.trim(), goals: goals.text.trim()); }), child: const Text('Explore this idea')),
      if (ideaResult != null) creatorStrategyPanel(),
      const SizedBox(height: 18),
      Text('Saved workspace items · ${savedItems.length}', style: Theme.of(context).textTheme.titleLarge),
      ...savedItems.map((item) => ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.bookmark_outline), title: Text(item['title']?.toString() ?? 'Saved item'), subtitle: Text(item['itemType']?.toString() ?? ''))),
      if (savedItems.isEmpty) const Text('No saved ideas yet.', style: TextStyle(color: Colors.white54)),
      const SizedBox(height: 18),
      Text('Upload analysis history · ${analysisHistory.length}', style: Theme.of(context).textTheme.titleLarge),
      ...analysisHistory.take(10).map((item) => ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.video_library_outlined), title: Text(item['title']?.toString() ?? item['fileName']?.toString() ?? 'Video analysis'), subtitle: Text(item['status']?.toString() ?? 'Unknown status'))),
      if (analysisHistory.isEmpty) const Text('No upload analyses yet.', style: TextStyle(color: Colors.white54)),
      const SizedBox(height: 10),
      OutlinedButton.icon(
        onPressed: () async {
          await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => UploadIntelligenceScreen(
              api: widget.api,
              workspaceId: workspaceId!,
              canManage: canManageWorkspace,
            ),
          ));
          if (mounted) await loadWorkspace();
        },
        icon: const Icon(Icons.video_camera_back_outlined),
        label: const Text('Open Upload Intelligence'),
      ),
      const SizedBox(height: 18),
      Text('Sync connected accounts', style: Theme.of(context).textTheme.titleLarge),
      ...accounts.map((a) => ListTile(contentPadding: EdgeInsets.zero, title: Text(a['displayName']?.toString() ?? a['username']?.toString() ?? 'Creator account'), subtitle: Text(a['platform']?.toString() ?? ''), trailing: canManageWorkspace ? IconButton(onPressed: busy ? null : () => run(() async { await widget.api.syncAccount(workspaceId!, a['id'].toString()); await loadWorkspace(); }), icon: const Icon(Icons.sync)) : null)),
    ]),
  );


  Widget creatorStrategyPanel() {
    final strategy = Map<String, dynamic>.from((ideaResult?['creatorStrategy'] as Map?) ?? const {});
    final advanced = Map<String, dynamic>.from((ideaResult?['advancedIntelligence'] as Map?) ?? const {});
    final positioning = Map<String, dynamic>.from((strategy['positioningHypothesis'] as Map?) ?? const {});
    final pillars = strategy['contentPillars'] as List<dynamic>? ?? [];
    final plan = Map<String, dynamic>.from((strategy['fourWeekStarterPlan'] as Map?) ?? const {});
    final cadence = Map<String, dynamic>.from((plan['suggestedCadence'] as Map?) ?? const {});
    final weeks = plan['weeks'] as List<dynamic>? ?? [];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(strategy['stage']?.toString().replaceAll('_', ' ') ?? 'CREATOR STRATEGY',
            style: const TextStyle(color: Color(0xFF93C5FD), fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          Text(positioning['statement']?.toString() ?? 'Your positioning hypothesis will appear here.',
            style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          Text('Content pillars', style: Theme.of(context).textTheme.titleSmall),
          ...pillars.map((raw) {
            final pillar = Map<String, dynamic>.from(raw as Map);
            final evidence = Map<String, dynamic>.from((pillar['evidence'] as Map?) ?? const {});
            return ListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: Text(pillar['name']?.toString() ?? 'Content pillar'),
              subtitle: Text('${evidence['status'] ?? 'HYPOTHESIS'} · ${evidence['matchingVideos'] ?? 0} matching videos'),
            );
          }),
          const Divider(),
          Text('Four-week starter plan', style: Theme.of(context).textTheme.titleSmall),
          Text('${cadence['postsPerWeek'] ?? 2} suggested posts per week · experiment, not a forecast',
            style: const TextStyle(color: Colors.white70, fontSize: 12)),
          ...weeks.map((raw) {
            final week = Map<String, dynamic>.from(raw as Map);
            final posts = week['suggestedPosts'] as List<dynamic>? ?? [];
            return ExpansionTile(
              tilePadding: EdgeInsets.zero,
              title: Text('Week ${week['week'] ?? ''}'),
              subtitle: Text(week['focus']?.toString() ?? ''),
              children: posts.map((postRaw) {
                final post = Map<String, dynamic>.from(postRaw as Map);
                return ListTile(
                  dense: true,
                  title: Text(post['idea']?.toString() ?? 'Content experiment'),
                  subtitle: Text('${post['pillar'] ?? ''} · ${post['format'] ?? ''}'),
                );
              }).toList(),
            );
          }),
          const SizedBox(height: 6),
          if (advanced.isNotEmpty) ...[
            const Divider(),
            Text('Advanced creator intelligence', style: Theme.of(context).textTheme.titleSmall),
            Text('Evidence status: ${advanced['status'] ?? 'CREATOR_BRIEF_ONLY'}', style: const TextStyle(color: Color(0xFF93C5FD), fontSize: 12)),
            const SizedBox(height: 6),
            Text('Comparable creators', style: Theme.of(context).textTheme.titleSmall),
            ...((advanced['comparableCreators'] as List<dynamic>?) ?? []).take(4).map((raw) {
              final item = Map<String, dynamic>.from(raw as Map);
              return ListTile(contentPadding: EdgeInsets.zero, dense: true, title: Text(item['title']?.toString() ?? 'Public creator'), subtitle: Text(item['reason']?.toString() ?? 'Public search candidate'), trailing: Text('${item['relevanceScore'] ?? 0}/100'));
            }),
            Text('Content experiments', style: Theme.of(context).textTheme.titleSmall),
            ...((advanced['recommendedExperiments'] as List<dynamic>?) ?? []).map((raw) {
              final item = Map<String, dynamic>.from(raw as Map);
              return ListTile(contentPadding: EdgeInsets.zero, dense: true, title: Text(item['topic']?.toString() ?? 'Topic test'), subtitle: Text(item['experiment']?.toString() ?? ''));
            }),
            ...((advanced['evidenceGaps'] as List<dynamic>?) ?? []).map((gap) => Text('• ${gap.toString()}', style: const TextStyle(color: Colors.white54, fontSize: 11))),
          ],
          const Text('Treat niche and positioning results as hypotheses. Validate them with public market research and your own audience feedback.',
            style: TextStyle(color: Colors.white54, fontSize: 11)),
        ]),
      ),
    );
  }

  Widget growthPanel() {
    final channels = growthSummary?['channelGrowth'] as List<dynamic>? ?? [];
    final cadence = growthSummary?['publishingCadence'] as List<dynamic>? ?? [];
    final ageAndGender = youtubeAudience?['ageAndGender'] as List<dynamic>? ?? [];
    final countries = youtubeAudience?['viewsByCountry'] as List<dynamic>? ?? [];
    final daily = youtubeEarnings?['daily'] as List<dynamic>? ?? [];
    final total = youtubeEarnings?['totalEstimatedRevenue'];
    final earningsAvailable = youtubeEarnings?['status'] == 'AVAILABLE' && total is num;
    return Card(child: ExpansionTile(
      initiallyExpanded: true,
      title: const Text('Growth & estimated earnings', style: TextStyle(fontWeight: FontWeight.bold)),
      subtitle: const Text('Provider-backed insights for this workspace'),
      children: [Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          DropdownButtonFormField<int>(initialValue: growthWindowDays, decoration: const InputDecoration(labelText: 'Reporting window'),
            items: [7, 30, 90].map((days) => DropdownMenuItem(value: days, child: Text('Last $days days'))).toList(),
            onChanged: (value) { if (value != null) run(() async { growthWindowDays = value; await loadGrowth(); }); }),
          const SizedBox(height: 14),
          Text('Publishing cadence', style: Theme.of(context).textTheme.titleMedium),
          const Text("Observed posts from synced source records only; this may not include the account's complete publishing history. Platform counts are kept separate.", style: TextStyle(color: Colors.white60, fontSize: 12)),
          if (cadence.isEmpty) const Padding(
            padding: EdgeInsets.symmetric(vertical: 8),
            child: Text('Publishing dates are not available for this reporting window yet.', style: TextStyle(color: Colors.white60)),
          ) else ...cadence.map((row) => ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(row['platform']?.toString() ?? 'Platform'),
            subtitle: Text('${row['publishedPosts'] ?? 0} observed posts · ${row['averagePerWeek'] ?? 0} per week on average'),
            trailing: const Icon(Icons.calendar_month_outlined, color: Color(0xFF93C5FD)),
          )),
          const Divider(),
          Text('Channel growth', style: Theme.of(context).textTheme.titleMedium),
          if (channels.isEmpty) const Text('No comparable channel snapshots are available yet.', style: TextStyle(color: Colors.white60))
          else ...channels.map((channel) {
            final current = channel['current'] as Map<String, dynamic>?;
            final change = channel['change'] as Map<String, dynamic>? ?? {};
            final views = change['views']; final subscribers = change['subscribers'];
            return ListTile(contentPadding: EdgeInsets.zero,
              title: Text(channel['account']?['displayName']?.toString() ?? 'YouTube channel'),
              subtitle: Text('Current views: ${current?['views'] ?? 'Unavailable'} · Subscribers: ${current?['subscribers'] ?? 'Unavailable'}\nWindow status: ${change['status'] ?? 'Unavailable'} · View change: ${views is num ? views : 'Unavailable'} · Subscriber change: ${subscribers is num ? subscribers : 'Unavailable'}'));
          }),
          const Divider(),
          Text('Audience insights', style: Theme.of(context).textTheme.titleMedium),
          Text(youtubeAudience?['message']?.toString() ?? 'Audience data is loading or unavailable.'),
          ...ageAndGender.map((row) => Text('${row['ageGroup']} · ${row['gender']}: ${row['viewerPercentage']}%')),
          ...countries.take(8).map((row) => Text('${row['countryCode']}: ${row['views']} views')),
          const Divider(),
          Text('Estimated earnings', style: Theme.of(context).textTheme.titleMedium),
          DropdownButtonFormField<String>(initialValue: earningsCurrency, decoration: const InputDecoration(labelText: 'Display currency'),
            items: const [DropdownMenuItem(value: 'UGX', child: Text('UGX · Ugandan shilling')), DropdownMenuItem(value: 'USD', child: Text('USD · US dollar')), DropdownMenuItem(value: 'EUR', child: Text('EUR · Euro')), DropdownMenuItem(value: 'GBP', child: Text('GBP · Pound sterling'))],
            onChanged: (value) { if (value != null) run(() async { earningsCurrency = value; await loadGrowth(); }); }),
          const SizedBox(height: 8),
          Text(youtubeEarnings?['message']?.toString() ?? 'Earnings data is loading or unavailable.'),
          if (earningsAvailable) Text('Estimated revenue: $earningsCurrency ${total.toStringAsFixed(2)}', style: Theme.of(context).textTheme.titleLarge?.copyWith(color: const Color(0xFF93C5FD))),
          ...daily.map((row) => ListTile(dense: true, contentPadding: EdgeInsets.zero, title: Text(row['date']?.toString() ?? ''), trailing: Text('$earningsCurrency ${(row['estimatedRevenue'] as num).toStringAsFixed(2)}'))),
          const Text('Confirmed payouts are not supplied by this report. Revenue is an estimate, not a payout guarantee.', style: TextStyle(color: Colors.white60, fontSize: 12)),
          const SizedBox(height: 8),
          const Text('Instagram and TikTok earnings are unavailable through the current Hookd connections. No earnings are inferred from views.', style: TextStyle(color: Colors.white60, fontSize: 12)),
        ]))]));
  }

  Widget metric(Map<String, dynamic> item, String name) {
    final metrics = item['metrics'] as Map<String, dynamic>? ?? {};
    final value = metrics[name] as Map<String, dynamic>?;
    final available = value != null && value['available'] == true;
    final displayValue = available ? value['value'].toString() : 'Unavailable';
    return Text('${name.toLowerCase()}: $displayValue',
      style: TextStyle(fontSize: 12, color: available ? Colors.white70 : Colors.white38));
  }
}
