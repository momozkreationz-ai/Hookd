import 'package:cookie_jar/cookie_jar.dart';
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

class HookdApi {
  HookdApi._(this._dio, this._storage);
  final Dio _dio;
  final FlutterSecureStorage _storage;
  static const _tokenKey = 'hookd_access_token';

  static Future<HookdApi> create() async {
    const baseUrl = String.fromEnvironment(
      'HOOKD_API_BASE_URL',
      defaultValue: 'http://10.0.2.2:3000/api/v1',
    );
    final directory = await getApplicationDocumentsDirectory();
    final jar = PersistCookieJar(
      storage: FileStorage('${directory.path}/hookd_cookies'),
      ignoreExpires: false,
    );
    final dio = Dio(BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 25),
      headers: {'Content-Type': 'application/json'},
    ));
    dio.interceptors.add(CookieManager(jar));
    return HookdApi._(dio, const FlutterSecureStorage());
  }

  Future<String?> get accessToken => _storage.read(key: _tokenKey);
  Future<void> _saveToken(String token) => _storage.write(key: _tokenKey, value: token);
  Future<void> _clearToken() => _storage.delete(key: _tokenKey);

  Future<dynamic> _request(
    String method,
    String path, {
    Map<String, dynamic>? data,
    bool authenticated = false,
    bool retryRefresh = true,
  }) async {
    final headers = <String, dynamic>{};
    if (authenticated) {
      final token = await accessToken;
      if (token != null) headers['Authorization'] = 'Bearer $token';
    }
    try {
      final response = await _dio.request<dynamic>(
        path,
        data: data,
        options: Options(method: method, headers: headers),
      );
      return response.data ?? <String, dynamic>{};
    } on DioException catch (error) {
      if (error.response?.statusCode == 401 && authenticated && retryRefresh) {
        try {
          final refreshed = await _request('POST', '/auth/refresh', retryRefresh: false);
          final token = (refreshed as Map<String, dynamic>)['accessToken'] as String?;
          if (token == null) rethrow;
          await _saveToken(token);
          return _request(method, path, data: data, authenticated: true, retryRefresh: false);
        } catch (_) {
          await _clearToken();
          rethrow;
        }
      }
      final body = error.response?.data;
      final message = body is Map ? body['message']?.toString() : null;
      throw Exception(message ?? error.message ?? 'Hookd request failed');
    }
  }

  Future<Map<String, dynamic>> login(String email, String password) async =>
      (await _request('POST', '/auth/login', data: {'email': email, 'password': password})) as Map<String, dynamic>;

  Future<Map<String, dynamic>> verifyMfa(String challengeToken, String code, {String? recoveryCode}) async =>
      (await _request('POST', '/auth/mfa/verify', data: {
        'challengeToken': challengeToken,
        if (code.isNotEmpty) 'code': code,
        if (recoveryCode != null && recoveryCode.isNotEmpty) 'recoveryCode': recoveryCode,
      })) as Map<String, dynamic>;

  Future<Map<String, dynamic>> beginRequiredMfa(String setupToken) async =>
      (await _request('POST', '/auth/mfa/setup-required', data: {'setupToken': setupToken})) as Map<String, dynamic>;

  Future<Map<String, dynamic>> confirmRequiredMfa(String setupToken, String code) async =>
      (await _request('POST', '/auth/mfa/confirm-required', data: {'setupToken': setupToken, 'code': code})) as Map<String, dynamic>;

  Future<void> acceptSession(Map<String, dynamic> response) async {
    final token = response['accessToken'] as String?;
    if (token == null) throw Exception('The API did not return an access token.');
    await _saveToken(token);
  }

  Future<List<dynamic>> platforms(String workspaceId) async =>
      (await _request('GET', '/platforms/workspaces/$workspaceId', authenticated: true)) as List<dynamic>;

  Future<List<dynamic>> accounts(String workspaceId) async =>
      (await _request('GET', '/platforms/workspaces/$workspaceId/accounts', authenticated: true)) as List<dynamic>;

  Future<Map<String, dynamic>?> restoreSession() async {
    if (await accessToken == null) return null;
    try {
      final profile = (await _request('GET', '/auth/me', authenticated: true)) as Map<String, dynamic>;
      final workspaces = (await _request('GET', '/workspaces', authenticated: true)) as List<dynamic>;
      return {'profile': profile, 'workspaces': workspaces};
    } catch (_) {
      await _clearToken();
      rethrow;
    }
  }
  Future<Map<String, dynamic>> media(String workspaceId) async =>
      (await _request('GET', '/platforms/workspaces/$workspaceId/media?limit=30', authenticated: true)) as Map<String, dynamic>;

  Future<Map<String, dynamic>> growthSummary(String workspaceId, int windowDays) async => (await _request('GET', '/platforms/workspaces/$workspaceId/growth?windowDays=$windowDays', authenticated: true)) as Map<String, dynamic>;
  Future<Map<String, dynamic>> youtubeAudience(String workspaceId, int windowDays) async => (await _request('GET', '/youtube/workspaces/$workspaceId/audience?windowDays=$windowDays', authenticated: true)) as Map<String, dynamic>;
  Future<Map<String, dynamic>> youtubeEarnings(String workspaceId, int windowDays, String currency) async => (await _request('GET', '/youtube/workspaces/$workspaceId/earnings?windowDays=$windowDays&currency=$currency', authenticated: true)) as Map<String, dynamic>;

  Future<List<dynamic>> savedItems(String workspaceId) async =>
      (await _request('GET', '/dashboard/workspaces/$workspaceId/saved', authenticated: true)) as List<dynamic>;

  Future<List<dynamic>> analysisHistory(String workspaceId) async {
    final result = await _request('GET', '/upload-intelligence/workspaces/$workspaceId/analyses', authenticated: true);
    if (result is List<dynamic>) return result;
    if (result is Map<String, dynamic>) return result['items'] as List<dynamic>? ?? [];
    return [];
  }

  Future<Map<String, dynamic>> discoverIdea(
    String workspaceId,
    String idea, {
    String interests = '',
    String skills = '',
    String audience = '',
    String goals = '',
  }) async =>
      (await _request('POST', '/intelligence/workspaces/$workspaceId/discovery/ideas', authenticated: true, data: {
        'idea': idea,
        'interests': interests.isEmpty ? idea : interests,
        'skills': skills,
        'intendedAudience': audience,
        'goals': goals.isEmpty ? 'Build a sustainable creator channel' : goals,
      })) as Map<String, dynamic>;

  Future<void> syncAccount(String workspaceId, String accountId) async {
    await _request('POST', '/platforms/workspaces/$workspaceId/accounts/$accountId/sync', authenticated: true);
  }
  Future<void> logout() async {
    try { await _request('POST', '/auth/logout'); } finally { await _clearToken(); }
  }
}
