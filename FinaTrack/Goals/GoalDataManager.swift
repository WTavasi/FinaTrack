//
//  GoalDataManager.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 24/06/2025.
//

class GoalDataManager {
    static let shared = GoalDataManager()
    private init() {}
    
    var goals: [Goal] = []
    
    func addGoal(_ goal: Goal) {
        goals.append(goal)
    }
}
