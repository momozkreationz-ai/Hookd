import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'api_client.dart';

class UploadIntelligenceScreen extends StatefulWidget {
  const UploadIntelligenceScreen({
    super.key,
    required this.api,
    required this.workspaceId,
    required this.canManage,
  });

  final HookdApi api;
  final String workspaceId;
  final bool canManage;

  @override
  State<UploadIntelligenceScreen> createState() => _UploadIntelligenceScreenState();
}

class _UploadIntelligenceScreenState extends State<UploadIntelligenceScreen> {
  final _title = TextEditingController();
  final _description = TextEditingController();
  List<dynamic> _analyses = [];
  PlatformFile? _selected;
  String? _pendingAnalysisId;
  bool _consent = false;
  bool _aiConsent = false;
  bool _loading = false;
  double? _progress;
  String? _error;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _title.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    try {
      final rows = await widget.api.analysisHistory(widget.workspaceId);
      if (mounted) setState(() { _analyses = rows; _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _pickVideo() async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['mp4', 'mov', 'webm', 'mkv'],
      allowMultiple: false,
      withData: false,
    );
    if (!mounted || result == null || result.files.isEmpty) return;
    final file = result.files.single;
    if (file.path == null) {
      setState(() => _error = 'This device did not provide a readable video file path.');
      return;
    }
    if (file.size <= 0 || file.size > (2 * 1024 * 1024 * 1024 - 1)) {
      setState(() => _error = 'Choose a video between 1 byte and 2 GB.');
      return;
    }
    setState(() {
      _selected = file;
      _pendingAnalysisId = null;
      _title.text = file.name.replaceFirst(RegExp(r'\.[^.]+$'), '');
      _error = null;
    });
  }

  String _mimeType(String name) {
    switch (name.split('.').last.toLowerCase()) {
      case 'mov': return 'video/quicktime';
      case 'webm': return 'video/webm';
      case 'mkv': return 'video/x-matroska';
      default: return 'video/mp4';
    }
  }

  Future<void> _upload() async {
    final file = _selected;
    if (file == null || file.path == null || !_consent || !widget.canManage) return;
    setState(() { _loading = true; _error = null; _progress = 0; });
    try {
      var analysisId = _pendingAnalysisId;
      if (analysisId == null) {
        final draft = await widget.api.createUploadDraft(
          widget.workspaceId,
          title: _title.text.trim().isEmpty ? file.name : _title.text.trim(),
          description: _description.text.trim(),
          fileName: file.name,
          mimeType: _mimeType(file.name),
          fileSizeBytes: file.size,
          consentToAiAnalysis: _aiConsent,
        );
        analysisId = draft['id']?.toString();
        if (analysisId == null || analysisId.isEmpty) {
          throw Exception('The API did not return an upload analysis identifier.');
        }
        _pendingAnalysisId = analysisId;
      }
      await widget.api.uploadVideo(
        widget.workspaceId,
        analysisId,
        file.path!,
        _mimeType(file.name),
        file.size,
        onProgress: (sent, total) {
          if (mounted) setState(() => _progress = total == 0 ? 0 : sent / total);
        },
      );
      if (!mounted) return;
      setState(() {
        _selected = null;
        _pendingAnalysisId = null;
        _title.clear();
        _description.clear();
        _consent = false;
        _aiConsent = false;
        _progress = null;
      });
      await _refresh();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Video uploaded securely and queued for analysis.')),
        );
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() { _loading = false; _progress = null; });
    }
  }

  String _formatBytes(dynamic value) {
    final bytes = int.tryParse(value?.toString() ?? '') ?? 0;
    if (bytes >= 1024 * 1024 * 1024) return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(1)} GB';
    if (bytes >= 1024 * 1024) return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    return '${(bytes / 1024).toStringAsFixed(0)} KB';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Upload Intelligence'),
        actions: [IconButton(onPressed: _loading ? null : _refresh, icon: const Icon(Icons.refresh))],
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Analyze a video', style: Theme.of(context).textTheme.titleLarge),
                  const SizedBox(height: 6),
                  const Text('Upload privately to inspect structure, pacing, transcript signals and evidence-backed opportunities. Hookd will not publish your video.'),
                  const SizedBox(height: 14),
                  OutlinedButton.icon(
                    onPressed: _loading ? null : _pickVideo,
                    icon: const Icon(Icons.video_file_outlined),
                    label: Text(_selected?.name ?? 'Choose video (MP4, MOV, WebM or MKV)'),
                  ),
                  if (_selected != null) ...[
                    const SizedBox(height: 8),
                    Text('${_selected!.name} · ${_formatBytes(_selected!.size)}', style: const TextStyle(color: Colors.white70)),
                    TextField(controller: _title, decoration: const InputDecoration(labelText: 'Analysis title')),
                    TextField(controller: _description, maxLines: 2, decoration: const InputDecoration(labelText: 'What should Hookd pay attention to? (optional)')),
                    const SizedBox(height: 10),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _consent,
                      onChanged: _loading ? null : (v) => setState(() => _consent = v ?? false),
                      title: const Text('I authorize Hookd to process this video for analysis.'),
                      controlAffinity: ListTileControlAffinity.leading,
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _aiConsent,
                      onChanged: _loading ? null : (v) => setState(() => _aiConsent = v ?? false),
                      title: const Text('Also allow optional AI video analysis (separate consent).'),
                      subtitle: const Text('Leave off to use the standard analysis pipeline.', style: TextStyle(fontSize: 12)),
                      controlAffinity: ListTileControlAffinity.leading,
                    ),
                    if (_progress != null) ...[
                      LinearProgressIndicator(value: _progress),
                      const SizedBox(height: 6),
                      const Text('Transferring video securely…', style: TextStyle(color: Colors.white70)),
                    ],
                    const SizedBox(height: 8),
                    FilledButton.icon(
                      onPressed: _loading || !_consent ? null : _upload,
                      icon: _loading ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.cloud_upload_outlined),
                      label: Text(_loading ? 'Uploading…' : _pendingAnalysisId == null ? 'Upload and analyze' : 'Resume upload'),
                    ),
                  ],
                  if (!widget.canManage) const Padding(
                    padding: EdgeInsets.only(top: 8),
                    child: Text('Your workspace role is read-only. You can review analyses but cannot upload or manage them.', style: TextStyle(color: Colors.white70)),
                  ),
                  if (_error != null) Padding(
                    padding: const EdgeInsets.only(top: 10),
                    child: Text(_error!, style: const TextStyle(color: Colors.redAccent)),
                  ),
                ]),
              ),
            ),
            const SizedBox(height: 18),
            Text('Analysis history · ${_analyses.length}', style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            if (_analyses.isEmpty) const Card(child: Padding(
              padding: EdgeInsets.all(18),
              child: Text('Your workspace has no video analyses yet.', textAlign: TextAlign.center),
            )),
            ..._analyses.map((raw) {
              final item = Map<String, dynamic>.from(raw as Map);
              final id = item['id']?.toString() ?? '';
              return Card(
                child: ListTile(
                  leading: const Icon(Icons.video_library_outlined, color: Color(0xFF93C5FD)),
                  title: Text(item['title']?.toString() ?? item['fileName']?.toString() ?? 'Video analysis'),
                  subtitle: Text('${item['status'] ?? 'UNKNOWN'} · ${item['createdAt'] ?? ''}'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: id.isEmpty ? null : () => Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => UploadAnalysisDetailScreen(api: widget.api, workspaceId: widget.workspaceId, analysisId: id, canManage: widget.canManage),
                  )),
                ),
              );
            }),
          ],
        ),
      ),
    );
  }
}

class UploadAnalysisDetailScreen extends StatefulWidget {
  const UploadAnalysisDetailScreen({super.key, required this.api, required this.workspaceId, required this.analysisId, required this.canManage});
  final HookdApi api;
  final String workspaceId;
  final String analysisId;
  final bool canManage;

  @override
  State<UploadAnalysisDetailScreen> createState() => _UploadAnalysisDetailScreenState();
}

class _UploadAnalysisDetailScreenState extends State<UploadAnalysisDetailScreen> {
  Map<String, dynamic>? _analysis;
  bool _loading = false;
  String? _error;

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final result = await widget.api.getUploadAnalysis(widget.workspaceId, widget.analysisId);
      if (mounted) setState(() => _analysis = result);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _feedback(String findingId, String action) async {
    try {
      await widget.api.submitUploadFindingFeedback(widget.workspaceId, widget.analysisId, findingId, action);
      await _load();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Feedback saved.')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _cancel() async {
    try {
      await widget.api.cancelUploadAnalysis(widget.workspaceId, widget.analysisId);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final row = _analysis;
    final findings = row?['findings'] as List<dynamic>? ?? [];
    final frames = row?['visualFrames'] as List<dynamic>? ?? [];
    return Scaffold(
      appBar: AppBar(title: const Text('Analysis details'), actions: [IconButton(onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh))]),
      body: _loading && row == null ? const Center(child: CircularProgressIndicator()) : ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_error != null) Text(_error!, style: const TextStyle(color: Colors.redAccent)),
          if (row == null) const Text('Analysis details are unavailable.') else ...[
            Text(row['title']?.toString() ?? row['fileName']?.toString() ?? 'Video analysis', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 6),
            Text('Status: ${row['status'] ?? 'UNKNOWN'} · AI: ${row['aiAnalysisStatus'] ?? 'NOT_REQUESTED'}', style: const TextStyle(color: Color(0xFF93C5FD))),
            if (['DRAFT', 'READY', 'QUEUED'].contains(row['status']) && widget.canManage)
              Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: _loading ? null : _cancel, icon: const Icon(Icons.cancel_outlined), label: const Text('Cancel analysis'))),
            if (row['errorMessage'] != null) Text(row['errorMessage'].toString(), style: const TextStyle(color: Colors.redAccent)),
            const SizedBox(height: 14),
            Text('Findings · ${findings.length}', style: Theme.of(context).textTheme.titleLarge),
            if (findings.isEmpty) const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('Findings will appear here when processing is complete.')),
            ...findings.map((raw) {
              final finding = Map<String, dynamic>.from(raw as Map);
              final id = finding['id']?.toString() ?? '';
              final rawEvidence = finding['evidence'];
              final evidenceMap = rawEvidence is Map ? Map<String, dynamic>.from(rawEvidence) : <String, dynamic>{};
              final evidence = finding['evidenceQuote'] ?? evidenceMap['quote'] ?? evidenceMap['text'] ?? finding['transcriptQuote'];
              final recommendation = finding['recommendation'] ?? finding['recommendedAction'] ?? finding['description'];
              final seconds = finding['timestampSeconds'] ?? finding['startSeconds'] ?? evidenceMap['timestampSeconds'] ?? evidenceMap['startSeconds'];
              return Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(finding['title']?.toString() ?? finding['category']?.toString() ?? 'Finding', style: Theme.of(context).textTheme.titleMedium),
                    if (finding['priority'] != null) Text('Priority: ${finding['priority']}', style: const TextStyle(color: Color(0xFF93C5FD), fontSize: 12)),
                    if (seconds != null) Text('At ${seconds}s', style: const TextStyle(color: Colors.white60, fontSize: 12)),
                    if (evidence != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Evidence: ${evidence.toString()}')),
                    if (recommendation != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text('Recommendation: ${recommendation.toString()}')),
                    if (id.isNotEmpty && widget.canManage) Wrap(spacing: 8, children: [
                      TextButton(onPressed: _loading ? null : () => _feedback(id, 'ACCEPTED'), child: const Text('Useful')),
                      TextButton(onPressed: _loading ? null : () => _feedback(id, 'REJECTED'), child: const Text('Not useful')),
                    ]),
                  ]),
                ),
              );
            }),
            if (frames.isNotEmpty) ...[
              const SizedBox(height: 14),
              Text('Visual evidence frames', style: Theme.of(context).textTheme.titleLarge),
              ...frames.map((raw) {
                final frame = Map<String, dynamic>.from(raw as Map);
                final url = frame['imageUrl']?.toString();
                return Card(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (url != null) Image.network(url, fit: BoxFit.contain, errorBuilder: (_, __, ___) => const Padding(padding: EdgeInsets.all(12), child: Text('Frame preview expired. Refresh the analysis to request a new private link.'))),
                  Padding(padding: const EdgeInsets.all(10), child: Text('Sample at ${frame['timestampSeconds'] ?? '?'} seconds')),
                ]));
              }),
            ],
            if (row['transcriptText'] != null && row['transcriptText'].toString().isNotEmpty) ...[
              const SizedBox(height: 14),
              ExpansionTile(title: const Text('Transcript'), children: [Padding(padding: const EdgeInsets.all(12), child: SelectableText(row['transcriptText'].toString()))]),
            ],
          ],
        ],
      ),
    );
  }
}
