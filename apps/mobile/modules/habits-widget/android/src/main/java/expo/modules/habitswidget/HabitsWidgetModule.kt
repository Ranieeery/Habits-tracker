package expo.modules.habitswidget

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class HabitsWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HabitsWidget")

    Function("begin") {
      appContext.reactContext?.let { HabitsWidgetProvider.begin(it.applicationContext) } ?: ""
    }

    Function("publish") { ticket: String, payload: String ->
      appContext.reactContext?.let {
        HabitsWidgetProvider.publish(it.applicationContext, ticket, payload)
      }
      Unit
    }

    Function("clear") {
      appContext.reactContext?.let { HabitsWidgetProvider.clear(it.applicationContext) }
      Unit
    }
  }
}
