#!/bin/sh
# Restore Rex UI preferences. Run with Rex closed.
defaults write com.superlogical.rex "Workspace.activityGrouping" -string "priority"
defaults write com.superlogical.rex "Workspace.appearance" -string "system"
defaults write com.superlogical.rex "Workspace.darkThemeID" -string "static-noir"
defaults write com.superlogical.rex "Workspace.interfaceStyle" -string "blendTheme"
defaults write com.superlogical.rex "Workspace.lightThemeID" -string "silver-point-light"
defaults write com.superlogical.rex "Workspace.sidebarCollapsed" -int 0
defaults write com.superlogical.rex "Workspace.sidebarPosition" -string "left"
defaults write com.superlogical.rex "Workspace.sidebarShowsActivity" -int 0
defaults write com.superlogical.rex "Workspace.tabBarEdge" -string "bottom"
defaults write com.superlogical.rex "Workspace.tabIconTintMode" -string "off"
defaults write com.superlogical.rex "Workspace.tabStyle" -string "vertical"
