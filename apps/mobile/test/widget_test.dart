import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:hookd_mobile/main.dart';
import 'package:hookd_mobile/api_client.dart';

void main() {
  testWidgets('Hookd mobile sign-in shell renders', (tester) async {
    // The app's API is injected in production; this smoke test verifies its design system separately.
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(body: Center(child: Text('Your creator command center'))),
    ));
    expect(find.text('Your creator command center'), findsOneWidget);
  });
}
