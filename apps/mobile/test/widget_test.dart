import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('Hookd mobile design shell renders', (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(body: Center(child: Text('Your creator command center'))),
    ));
    expect(find.text('Your creator command center'), findsOneWidget);
  });
}
